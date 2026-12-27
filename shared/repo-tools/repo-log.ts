/**
 * Which commits the history shows. A commit's subject speaks of the files it touched, so one that touched only folders
 * closed to the reader, or files that are never read, is left out. One that also touched an open file stays without its
 * subject, and not at all where the subject was searched: being found would tell the word.
 */
import { isNamablePath } from './deny';
import { isRepoReleased } from './repo-gate';
import type { GitResult, RepoRef } from './types';

/** One commit: a separator no subject holds, its line, then the files it touched, relative to the repository's folder; a merge against its first parent. */
export const LOG_FORMAT: readonly string[] = ['--date=short', '--format=%x1e%h%x09%ad%x09%an%x09%s', '--name-only', '--full-diff', '--no-renames', '--relative', '--diff-merges=first-parent'];

/** How many commits one further look reads, and how many looks fill the list. */
const MORE = 200;
const LOOKS = 5;

/** A commit as the reader may see it, and the files it touched; null: git did not name them all, or in a way that cannot be judged. */
export interface OpenCommit {
  readonly line: string;
  readonly files: readonly string[] | null;
  /** Its subject is left out, so it says nothing of these files. */
  readonly silent?: true;
}

export interface OpenCommits {
  readonly commits: readonly OpenCommit[];
  /** Whether a commit was left out. */
  readonly held: boolean;
  /** Fewer than asked for, and older commits were not looked at. */
  readonly stopped: boolean;
}

/** What is asked: how many commits, and whether a word of the message was searched. */
export interface LogAsk {
  readonly limit: number;
  readonly searched: boolean;
}

const NO_SUBJECT = '[subject left out: it also touches files closed to you]';

/** The newest commits the reader may see; `read` is `git log` for a number of commits after the first `skip`. */
export async function openCommits(repo: RepoRef, { limit, searched }: LogAsk, read: (count: number, skip: number) => Promise<GitResult>): Promise<OpenCommits> {
  const open: OpenCommit[] = [];
  let held = false;
  let skip = 0;
  let ended = false;
  for (let look = 0; look <= LOOKS && open.length < limit && !ended; look += 1) {
    const count = look === 0 ? limit : MORE;
    const { stdout, cut } = await read(count, skip);
    const commits = stdout.split('\x1e').filter((block) => block.trim() !== '');
    const some = commits.flatMap((block, i) => (cut === true && i === commits.length - 1 ? cutOff(repo, block, searched) : shown(repo, block, searched)));
    open.push(...some);
    held ||= some.length < commits.length;
    skip += commits.length;
    ended = commits.length === 0 || (cut !== true && commits.length < count);
  }
  return { commits: open.slice(0, limit), held, stopped: !ended && open.length < limit };
}

const withoutSubject = (line: string): string => [...line.split('\t').slice(0, 3), NO_SUBJECT].join('\t');

/** A commit whose files git did not name to the end: one of the rest may be closed, so it is taken for one that touches closed files. */
function cutOff(repo: RepoRef, block: string, searched: boolean): OpenCommit[] {
  const [head = '', ...rest] = block.split('\n');
  const files = rest.slice(0, -1).filter((file) => file.trim() !== '');
  return searched || !files.some((file) => isOpen(repo, file)) ? [] : [{ line: withoutSubject(head.trimEnd()), files: null, silent: true }];
}

/** The commit's line as the reader may see it; none for one that is left out. */
function shown(repo: RepoRef, block: string, searched: boolean): OpenCommit[] {
  const [head = '', ...rest] = block.split('\n');
  const line = head.trimEnd();
  const named = rest.filter((file) => file.trim() !== '');
  const files = repo.access === undefined && repo.deny === undefined ? [] : named;
  const told = named.length === 0 || named.some((file) => file.startsWith('"')) ? null : named;
  const open = files.filter((file) => isOpen(repo, file));
  if (open.length === files.length) {
    return files.length === 0 && (repo.access !== undefined || repo.deny !== undefined) ? [] : [{ line, files: told }];
  }
  return open.length === 0 || searched ? [] : [{ line: withoutSubject(line), files: told, silent: true }];
}

/** git writes a name with a quote or a control character in quotes: it cannot be judged. A picture or another binary file closes nothing. */
function isOpen(repo: RepoRef, file: string): boolean {
  return !file.startsWith('"') && isNamablePath(file, repo.deny) && isRepoReleased(repo, file);
}
