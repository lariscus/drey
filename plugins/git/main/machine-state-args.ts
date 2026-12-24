import { MACHINE_STATE_EXCLUDES, isMachineStatePath } from '../../../shared/structural-folders';

/**
 * The commands that gather files in bulk. Each leaves Drey's own machine
 * state (`.drafts/`, atomic-write temp files; the one rule is
 * `shared/structural-folders.ts`) out, through a pathspec exclude relative
 * to the vault folder -- so no `.gitignore` is written into the user's
 * vault, and a vault inside a larger repository keeps working.
 *
 * The runner is literal about paths (a file called `*.md` is no pattern);
 * the exclude is pathspec magic, so these commands run with
 * `pathspecMagic` and wrap every user path as `:(literal)path` themselves.
 *
 * A path the user names that is itself machine state (only a file git
 * already tracks is ever listed) is staged as asked, without the exclude:
 * that is a deliberate act.
 */

export interface GitCall {
  readonly args: string[];
  readonly pathspecMagic: boolean;
}

const literal = (p: string): string => `:(literal)${p}`;

/** `git add` calls for a stage request; no paths = the whole vault. */
export function stageCalls(paths: readonly string[]): GitCall[] {
  const wanted = paths.length > 0 ? paths : ['.'];
  const deliberate = wanted.filter((p) => isMachineStatePath(p));
  const bulk = wanted.filter((p) => !isMachineStatePath(p));
  const calls: GitCall[] = [];
  if (bulk.length > 0) {
    calls.push({ args: ['add', '-A', '--', ...bulk.map(literal), ...MACHINE_STATE_EXCLUDES], pathspecMagic: true });
  }
  if (deliberate.length > 0) {
    calls.push({ args: ['add', '-A', '--', ...deliberate], pathspecMagic: false });
  }
  return calls;
}

/** `git stash push` of the vault's changes, machine state left where it is. */
export function stashPushCall(note: string): GitCall {
  return {
    args: ['stash', 'push', '--include-untracked', ...(note === '' ? [] : ['-m', note]), '--', literal('.'), ...MACHINE_STATE_EXCLUDES],
    pathspecMagic: true,
  };
}
