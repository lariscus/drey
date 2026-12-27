/**
 * The four repository reads (req-611): each takes the call's arguments and returns the text the
 * model reads, or throws a {@link RepoRefusal}. Git does the listing, searching and history (the
 * installed git, ADR-0065); every path git names passes the deny list before it is shown. The caps
 * are {@link REPO_LIMITS}. What an answer says about closed files never depends on the words or the
 * pattern asked for: it would tell whether they stand there.
 */
import { isLinkedFileRefusal } from '../../packages/workspace/src/deny/linked-file';
import { globToRegExp, isClosed } from '../vault-tools';
import { isReadablePath } from './deny';
import { LOG_FORMAT, openCommits, type OpenCommits } from './repo-log';
import { RepoRefusal, assertReadable, realPlace, relativePathOf, resolvedFile } from './repo-paths';
import { holdsClosed, isRepoReleased, repoDecision, repoGatedLines, repoRefusal } from './repo-gate';
import { TOOL_RESULT_MAX_CHARS } from '../llm';
import { REPO_LIMITS, type GitResult, type RepoHost, type RepoRef } from './types';

type Args = Readonly<Record<string, unknown>>;

/** What one call answers, and the files and folders the text names or shows, relative to the repository; null: it cannot be told which. */
export interface RepoAnswer {
  readonly text: string;
  readonly shown: readonly string[] | null;
  /** The folders of the files the text speaks of without naming them; absent: it names all, or it cannot be told. */
  readonly folders?: readonly string[];
}

/** Above this many the folders are not told: a caller keeps them with the call. */
const MOST_FOLDERS = 200;

const clip = (line: string): string => (line.length > REPO_LIMITS.lineChars ? `${line.slice(0, REPO_LIMITS.lineChars)}…` : line);

function textArg(args: Args, key: string): string {
  const value = args[key];
  return typeof value === 'string' ? value.trim() : '';
}

function countArg(args: Args, key: string, fallback: number, max: number): number {
  const value = args[key];
  return typeof value === 'number' && Number.isFinite(value) && value >= 1 ? Math.min(Math.floor(value), max) : fallback;
}

async function gitOk(host: RepoHost, repo: RepoRef, gitArgs: readonly string[], signal: AbortSignal | undefined, okCodes: readonly number[] = [0]): Promise<GitResult> {
  const result = await host.git(repo.root, ['-c', 'core.quotepath=off', '-c', 'color.ui=false', ...gitArgs], signal);
  if (!okCodes.includes(result.code)) {
    const line = result.stderr.trim().split('\n').at(-1) ?? '';
    throw new RepoRefusal(`git could not read ${repo.name}${line === '' ? '' : `: ${line}`}.`);
  }
  return result;
}

/** Folds many paths into the next folder level under `base`: each folder with its number of files, a file with null. */
function folded(paths: readonly string[], base: string): (readonly [path: string, files: number | null])[] {
  const counts = new Map<string, number>();
  const files: string[] = [];
  for (const path of paths) {
    const rest = base === '' ? path : path.slice(base.length + 1);
    const slash = rest.indexOf('/');
    if (slash < 0) {
      files.push(path);
    } else {
      const folder = `${base === '' ? '' : `${base}/`}${rest.slice(0, slash)}/`;
      counts.set(folder, (counts.get(folder) ?? 0) + 1);
    }
  }
  return [...counts, ...files.map((file): readonly [string, null] => [file, null])];
}

/** req-817: a folder the gate excludes is refused as a whole; one on request may still hold released folders below it. */
function assertNotExcluded(repo: RepoRef, base: string): void {
  if (isClosed(repoDecision(repo, base))) {
    throw new RepoRefusal(repoRefusal(repo, base, true) ?? `${base} is denied.`);
  }
}

/** req-817: the result with the lines that name what the gate held back, when it held anything. */
function withGated(text: string, repo: RepoRef, held: readonly string[]): string {
  const lines = repoGatedLines(repo, held);
  return lines.length === 0 ? text : `${text}\n[searched allowed folders only]\n${lines.join('\n')}`;
}

/** D-337: the files of `paths` (repository-relative) that have a second name on disk (a hard link). */
async function linkedFiles(host: RepoHost, repo: RepoRef, paths: readonly string[]): Promise<ReadonlySet<string>> {
  const linked = new Set<string>();
  for (const path of new Set(paths)) {
    const info = await host.stat(`${repo.root.replace(/\\/g, '/')}/${path}`);
    if (info !== null && (info.links ?? 1) > 1) {
      linked.add(path);
    }
  }
  return linked;
}

/** What every search ends with: how many such files matched is not said, their words may be a closed file's. */
const LINKED_NOTE = '\n[files with more than one name on disk (hard links) are not searched]';

/** Where each folder of `paths` really lies ({@link realPlace}); one that is not on disk is no link and keeps its name. */
async function realFolders(host: RepoHost, repo: RepoRef, paths: readonly string[]): Promise<ReadonlyMap<string, string | null>> {
  const folders = [...new Set(paths.map(folderOf))];
  return new Map(await Promise.all(folders.map(async (folder) => [folder, await placeOrName(host, repo, folder)] as const)));
}

async function placeOrName(host: RepoHost, repo: RepoRef, folder: string): Promise<string | null> {
  const real = folder === '' ? '' : await realPlace(host, repo, folder);
  return real === undefined ? folder : real;
}

const folderOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')));

/** The files under `base` the tools may name: the ones the reader may see, and the ones the gate holds back, each judged by its name and where its folder really lies. A folder that leads out of the repository is left out. */
async function filesUnder(host: RepoHost, repo: RepoRef, base: string, signal: AbortSignal | undefined): Promise<{ readonly open: readonly string[]; readonly held: readonly string[]; readonly cut: boolean }> {
  const { stdout, cut } = await gitOk(host, repo, ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', base === '' ? '.' : base], signal);
  const names = stdout.split('\0');
  const whole = cut === true ? names.slice(0, -1) : names;
  const readable = [...new Set(whole.filter((p) => p !== ''))].filter((p) => isReadablePath(p, repo.deny)).sort();
  const folders = await realFolders(host, repo, readable);
  const open: string[] = [];
  const held: string[] = [];
  for (const path of readable) {
    const folder = folders.get(folderOf(path)) ?? null;
    const real = folder === null ? null : `${folder === '' ? '' : `${folder}/`}${path.slice(path.lastIndexOf('/') + 1)}`;
    if (!isRepoReleased(repo, path)) {
      held.push(path);
    } else if (real !== null && !isRepoReleased(repo, real)) {
      held.push(real);
    } else if (real !== null && isReadablePath(real, repo.deny)) {
      open.push(path);
    }
  }
  return { open, held, cut: cut === true };
}

export async function repoList(host: RepoHost, repo: RepoRef, args: Args, signal?: AbortSignal): Promise<RepoAnswer> {
  const base = relativePathOf(args['path']);
  assertReadable(base, repo.deny);
  assertNotExcluded(repo, base);
  const { open, held, cut } = await filesUnder(host, repo, base, signal);
  const glob = textArg(args, 'glob');
  const pattern = glob === '' ? null : globToRegExp(glob);
  const paths = open.filter((p) => pattern === null || pattern.test(p));
  const more = cut ? '\n[the listing was cut off: there are more files than git could name; list one folder]' : '';
  if (paths.length === 0) {
    const none = withGated(`No ${held.length === 0 ? '' : 'allowed '}files in ${repo.name}${base === '' ? '' : `/${base}`}${glob === '' ? '' : ` match ${glob}`}.${more}`, repo, held);
    return { text: none, shown: [] };
  }
  if (paths.length <= REPO_LIMITS.listEntries) {
    return { text: withGated(`${paths.length} files in ${repo.name}${base === '' ? '' : `/${base}`}:\n${paths.join('\n')}${more}`, repo, held), shown: paths };
  }
  const rows = folded(paths, base).slice(0, REPO_LIMITS.listEntries);
  const lines = rows.map(([path, files]) => (files === null ? path : `${path} (${files} files)`));
  const text = withGated(`${paths.length} files in ${repo.name}${base === '' ? '' : `/${base}`}, by folder; list one of them next:\n${lines.join('\n')}${more}`, repo, held);
  return { text, shown: rows.map(([path]) => path) };
}

/** The files of `paths` the reader may see by their name and by where they really lie: git searches behind a folder link too. */
async function openByPlace(host: RepoHost, repo: RepoRef, paths: readonly string[]): Promise<ReadonlySet<string>> {
  const open = new Set<string>();
  for (const path of new Set(paths.filter((one) => isRepoReleased(repo, one)))) {
    const real = await realPlace(host, repo, path);
    if (typeof real === 'string' && isReadablePath(real, repo.deny) && isRepoReleased(repo, real)) {
      open.add(path);
    }
  }
  return open;
}

export async function repoGrep(host: RepoHost, repo: RepoRef, args: Args, signal?: AbortSignal): Promise<RepoAnswer> {
  const query = textArg(args, 'query');
  if (query === '') {
    throw new RepoRefusal('`query` is empty: give the text to find.');
  }
  const base = relativePathOf(args['path']);
  assertReadable(base, repo.deny);
  assertNotExcluded(repo, base);
  const mode = args['regex'] === true ? '-E' : '-F';
  const { stdout, cut } = await gitOk(host, repo, ['grep', '-n', '-I', '-i', '--untracked', mode, '-e', query, '--', base === '' ? '.' : base], signal, [0, 1]);
  const printed = stdout.split('\n');
  const matched = (cut === true ? printed.slice(0, -1) : printed)
    .map((line) => /^(.*?):(\d+):(.*)$/.exec(line))
    .filter((match): match is RegExpExecArray => match !== null && isReadablePath(match[1]!, repo.deny));
  // D-337: a file with a second name on disk is not searched.
  const linked = await linkedFiles(host, repo, matched.map((m) => m[1]!));
  // req-817: a line of a folder the gate holds back is not shown; the closed folders are named, matched or not.
  const open = await openByPlace(host, repo, matched.map((m) => m[1]!));
  const hits = matched.filter((m) => open.has(m[1]!) && !linked.has(m[1]!));
  const held = holdsClosed(repo) ? (await filesUnder(host, repo, base, signal)).held : [];
  const note = `${cut === true ? '\n[the search was cut off: more matching lines than can be read; narrow the query or the path]' : ''}${LINKED_NOTE}`;
  if (hits.length === 0) {
    return { text: withGated(`No line in ${repo.name}${base === '' ? '' : `/${base}`} contains ${JSON.stringify(query)}.${note}`, repo, held), shown: [] };
  }
  const first = hits.slice(0, REPO_LIMITS.grepLines);
  const shown = first.map((m) => `${m[1]}:${m[2]}: ${clip(m[3]!.trim())}`);
  const more = hits.length > shown.length ? `\n[${hits.length - shown.length} more matching lines, narrow the query or the path]` : '';
  return { text: withGated(`${hits.length} matching lines in ${repo.name}:\n${shown.join('\n')}${more}${note}`, repo, held), shown: first.map((m) => m[1]!) };
}

/** What the lines around the text of a file take in one answer, the marks of its block included. */
const AROUND_ROOM = 2_000;

/** The first lines that fit into `room` characters, one at least. */
function fitting(lines: readonly string[], room: number): readonly string[] {
  let chars = 0;
  const end = lines.findIndex((line, at) => (chars += line.length + 10) > room && at > 0);
  return end === -1 ? lines : lines.slice(0, end);
}

/** `resultChars`: what one answer may have where the model's window is known; then a file comes whole up to it. */
export async function repoRead(host: RepoHost, repo: RepoRef, args: Args, resultChars?: number): Promise<RepoAnswer> {
  const path = relativePathOf(args['path']);
  const file = await resolvedFile(host, repo, path);
  const info = await host.stat(file);
  if (info === null || !info.file) {
    throw new RepoRefusal(`${path} is a folder, list it with repo_list.`);
  }
  const bytes = await host.readHead(file, REPO_LIMITS.readBytes).catch((error: unknown) => {
    throw isLinkedFileRefusal(error) ? new RepoRefusal(`${path} is not read: ${error.message}.`) : error;
  });
  if (bytes.includes(0)) {
    throw new RepoRefusal(`${path} is not read: it is a binary file.`);
  }
  const lines = new TextDecoder('utf-8').decode(bytes).replace(/\r\n/g, '\n').split('\n');
  const cut = info.size > REPO_LIMITS.readBytes;
  if (cut) {
    lines.pop(); // the last line may be cut in the middle
  }
  const offset = countArg(args, 'offset', 1, Math.max(1, lines.length));
  const most = resultChars === undefined ? REPO_LIMITS.readLines : lines.length;
  const limit = countArg(args, 'limit', most, most);
  const part = fitting(lines.slice(offset - 1, offset - 1 + limit), (resultChars ?? TOOL_RESULT_MAX_CHARS) - AROUND_ROOM);
  const last = offset - 1 + part.length;
  const width = String(last).length;
  const body = part.map((line, i) => `${String(offset + i).padStart(width)}  ${line}`).join('\n');
  const range = `${repo.name}/${path}, lines ${offset}–${last} of ${lines.length}${cut ? ` (the file is larger; read up to ${REPO_LIMITS.readBytes / 1024} KB)` : ''}`;
  const next = last < lines.length ? `\n[more: offset ${last + 1}]` : '';
  return { text: `${range}:\n${body}${next}`, shown: [path] };
}

/** What follows the commits. With a word asked for it is always the same: which commits hold it is not said. */
function logNotes({ held, stopped }: OpenCommits, searched: boolean): string {
  if (searched) {
    return '\n[a search for words leaves out commits that touch files closed to you or never read, and may end before the oldest commit]';
  }
  const leftOut = held ? '\n[commits that touch only folders closed to you or files never read are left out]' : '';
  return `${leftOut}${stopped ? '\n[older commits are not shown: only a part of the history was read; ask for one path]' : ''}`;
}

export async function gitLog(host: RepoHost, repo: RepoRef, args: Args, signal?: AbortSignal): Promise<RepoAnswer> {
  const path = relativePathOf(args['path']);
  assertReadable(path, repo.deny);
  // req-817: the history of a folder she may not read is not hers either.
  const gated = repoRefusal(repo, path, true);
  if (gated !== null) {
    throw new RepoRefusal(gated);
  }
  const query = textArg(args, 'query');
  const limit = countArg(args, 'limit', REPO_LIMITS.logDefault, REPO_LIMITS.logMax);
  const filter = [...(query === '' ? [] : ['-i', '--fixed-strings', `--grep=${query}`]), '--', path === '' ? '.' : path];
  const read = (count: number, skip: number): Promise<GitResult> => gitOk(host, repo, ['log', `-n${count}`, ...(skip === 0 ? [] : [`--skip=${skip}`]), ...LOG_FORMAT, ...filter], signal);
  const searched = query !== '';
  const found = await openCommits(repo, { limit, searched }, read);
  const commits = found.commits.map(({ line }) => clip(line.replace(/\t/g, '  ')));
  const notes = logNotes(found, searched);
  if (commits.length === 0) {
    return { text: `No ${found.held && !searched ? 'allowed ' : ''}commits in ${repo.name}${path === '' ? '' : ` touch ${path}`}${query === '' ? '' : ` with "${query}" in the message`}.${notes}`, shown: [] };
  }
  // A subject speaks of the files its commit touched.
  const files = found.commits.map((commit) => commit.files);
  const shown = files.includes(null) ? null : files.flatMap((touched) => touched ?? []);
  const spoken = found.commits.filter((commit) => commit.silent !== true).map((commit) => commit.files);
  const folders = [...new Set(spoken.flatMap((touched) => touched ?? []).map(folderOf))];
  return { text: `${commits.length} commits in ${repo.name}${path === '' ? '' : ` that touch ${path}`}, newest first (hash  date  author  subject):\n${commits.join('\n')}${notes}`, shown, ...(spoken.includes(null) || folders.length > MOST_FOLDERS ? {} : { folders }) };
}
