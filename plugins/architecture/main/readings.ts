import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { FACTS_FORMAT, isProductFile, ReadingFailed, type CodeFactsProgram, type ReadingGap, type TreeFacts, type TreeListing } from '../../../packages/code-facts/src';
import type { ProjectState, ReadingResult, Unread } from '../shared/messages';
import { CodeMap } from '../shared/code-map';
import { GROUP_FILE, PICTURE_FILE } from './functions/choice-files';
import { askGit } from './git';

/** The facts of a commit as they are worked with. */
export interface ReadCode {
  readonly commit: string;
  readonly at: string;
  readonly facts: TreeFacts;
  readonly map: CodeMap;
  /** Product code in languages nobody here reads. */
  readonly unread: readonly string[];
}

/** Stands among what was not read when git did not list the files. */
const UNLISTED = 'files in other languages, as git did not list them';

/** So many commits of a project are kept. */
const KEPT = 3;

const WHY: Readonly<Record<ReadingGap, Unread>> = {
  'no-typescript-code': 'no_code',
  'too-large': 'too_large',
  'too-long': 'too_long',
  git: 'git',
  stopped: 'stopped',
  failed: 'failed',
  'parts-file': 'failed',
  'damaged-facts': 'failed',
};

/** Reads the code of a commit when it is asked to, one commit at a time, and keeps the facts in the plugin's own folder. */
export class Readings {
  /** The last ones looked at. Reading seven megabytes again for each click would be felt. */
  private open: { readonly root: string; readonly code: ReadCode } | null = null;
  private running: AbortController | null = null;
  /** What `stop` waits for. */
  private ended: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly program: Pick<CodeFactsProgram, 'listingOf' | 'read'>,
    private readonly folder: string,
    private readonly log: (line: string) => void,
  ) {}

  async state(root: string): Promise<ProjectState> {
    const head = await askGit(root, 'rev-parse', '--verify', '--quiet', 'HEAD^{commit}');
    const listing = head === null ? null : await this.program.listingOf(root, head).catch(() => null);
    const code = await this.code(root, head);
    return {
      head,
      // A commit that cannot even be listed has code as far as anybody knows: reading it then says what is wrong.
      hasCode: listing?.hasCode ?? head !== null,
      files: listing?.files.length ?? 0,
      took: code?.facts.cost.ms ?? null,
      read: code === null ? null : { commit: code.commit, at: code.at, gaps: [...new Set([...code.unread, ...code.facts.gaps.files, ...code.facts.gaps.imports.map(({ file, name }) => `${file} > ${name}`)])].sort(), notSought: Object.keys(code.facts.gaps.notSought), edited: await this.edited(root, code.commit) },
    };
  }

  /** What lies in the folder and is not as the commit has it: a line of the picture can be another one there. */
  private async edited(root: string, commit: string): Promise<readonly string[] | null> {
    const asked = Promise.all([askGit(root, 'diff', '--name-only', '--no-ext-diff', '--no-renames', '-z', commit), askGit(root, 'ls-files', '--others', '--exclude-standard', '-z')]);
    const answers = await asked.catch(() => [null]);
    if (answers.includes(null)) {
      return null;
    }
    const files = answers.flatMap((answer) => answer!.split('\0'));
    return [...new Set(files)].filter((file) => isProductFile(file) || file.endsWith(GROUP_FILE) || file.endsWith(PICTURE_FILE)).sort();
  }

  /** The facts of the commit that is checked out, else the last ones there are. */
  async code(root: string, head?: string | null): Promise<ReadCode | null> {
    // Without an answer the last facts there are still say something, and `state` says that the rest is unknown.
    const wanted = head === undefined ? await askGit(root, 'rev-parse', '--verify', '--quiet', 'HEAD^{commit}').catch(() => null) : head;
    const kept = await this.kept(root);
    const best = kept.find(({ commit }) => commit === wanted) ?? kept[0];
    if (best === undefined) {
      return null;
    }
    if (this.open?.root !== root || this.open.code.commit !== best.commit) {
      const code = await this.load(root, best.commit, best.at);
      // What git did not say it may say the next time.
      this.open = code === null || code.unread.includes(UNLISTED) ? null : { root, code };
      return code;
    }
    return this.open?.code ?? null;
  }

  /** Reads the commit that is checked out. A second call while one runs is refused, never put in a line. */
  async read(root: string): Promise<ReadingResult> {
    if (this.running !== null) {
      return { read: false, why: 'busy' };
    }
    const running = new AbortController();
    this.running = running;
    const work = this.readHead(root, running.signal).catch((error: unknown): ReadingResult => {
      this.log(`architecture: the code was not read: ${error instanceof Error ? error.message : String(error)}`);
      return { read: false, why: error instanceof ReadingFailed ? WHY[error.gap] : 'failed' };
    });
    this.ended = work;
    try {
      return await work;
    } finally {
      this.running = null;
    }
  }

  async stop(): Promise<void> {
    this.running?.abort();
    await this.ended;
  }

  /** Lets go of what lies in memory. */
  forget(): void {
    this.open = null;
  }

  private async readHead(root: string, signal: AbortSignal): Promise<ReadingResult> {
    const head = await askGit(root, 'rev-parse', '--verify', '--quiet', 'HEAD^{commit}');
    if (head === null) {
      return { read: false, why: 'no_commit' };
    }
    const listing: TreeListing = await this.program.listingOf(root, head);
    if (!listing.hasCode) {
      return { read: false, why: 'no_code' };
    }
    await mkdir(this.placeOf(root), { recursive: true });
    await this.program.read(root, listing, this.fileOf(root, head), { signal, onSpawn: () => undefined });
    for (const { commit } of (await this.kept(root)).filter((one) => one.commit !== head).slice(KEPT - 1)) {
      await rm(this.fileOf(root, commit), { force: true });
    }
    return { read: true };
  }

  private placeOf(root: string): string {
    return path.join(this.folder, createHash('sha256').update(root.toLowerCase()).digest('hex').slice(0, 16));
  }

  private readonly fileOf = (root: string, commit: string): string => path.join(this.placeOf(root), `${commit}.json`);

  /** The commits there are facts of, the last one read first. */
  private async kept(root: string): Promise<readonly { readonly commit: string; readonly at: string }[]> {
    const names = await readdir(this.placeOf(root)).catch(() => []);
    const commits = names.flatMap((name) => (/^([0-9a-f]{40,64})\.json$/.exec(name) ?? []).slice(1));
    const dated = await Promise.all(commits.map(async (commit) => ({ commit, ms: await stat(this.fileOf(root, commit)).then(({ mtimeMs }) => mtimeMs, () => 0) })));
    return dated.sort((a, b) => b.ms - a.ms).map(({ commit, ms }) => ({ commit, at: new Date(ms).toISOString() }));
  }

  /** Facts of another form, damaged ones and those that lack a language go: they are read anew. */
  private async load(root: string, commit: string, at: string): Promise<ReadCode | null> {
    const file = this.fileOf(root, commit);
    try {
      const facts = JSON.parse(await readFile(file, 'utf8')) as TreeFacts;
      if (facts.format === FACTS_FORMAT) {
        const listing = await this.program.listingOf(root, commit).catch(() => null);
        // Code that can be read now and could not when the facts were made, for want of a reader of its language.
        const isWhole = listing === null || listing.files.map((line) => line.slice(line.indexOf(' ') + 1).trimEnd()).every((name) => !isProductFile(name) || facts.files[name] !== undefined);
        if (isWhole) {
          return { commit, at, facts, map: new CodeMap(facts), unread: listing?.unread ?? [UNLISTED] };
        }
      }
    } catch (error) {
      this.log(`architecture: kept facts of ${commit} do not read: ${error instanceof Error ? error.message : String(error)}`);
    }
    await rm(file, { force: true });
    return null;
  }
}
