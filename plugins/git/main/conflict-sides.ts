import type { GitOperation } from '../shared/status';
import type { GitRunner, GitRunOptions } from './git-runner';

/** Whose version the owner wants: the branch's own (`ours`) or the incoming one (`theirs`). */
export type Side = 'ours' | 'theirs';

/** git's name for the owner's side. A rebase replays his commits onto the incoming ones, so git calls his own "theirs". */
export function gitSideOf(side: Side, operation: GitOperation | null): Side {
  if (operation?.kind !== 'rebase') {
    return side;
  }
  return side === 'ours' ? 'theirs' : 'ours';
}

const STAGE_SIDE: Readonly<Record<string, Side | undefined>> = { '2': 'ours', '3': 'theirs' };

/**
 * Which of git's sides have the conflicted file `path` (relative to `cwd`), read from the index; null when the file is
 * in no conflict. Only this says that a side deleted the file: a checkout also fails for a locked index or a held file.
 */
export async function sidesWithFile(
  git: GitRunner,
  repo: { readonly cwd: string; readonly root: string },
  path: string,
  before: GitRunOptions['before'],
): Promise<ReadonlySet<Side> | null> {
  const out = await git.run(repo.cwd, ['ls-files', '--unmerged', '-z', '--', path], { readOnly: true, before }, repo.root);
  // <mode> <object> <stage>\t<path>
  const stages = out
    .split('\0')
    .filter((record) => record.slice(record.indexOf('\t') + 1) === path && record !== '')
    .map((record) => record.slice(0, record.indexOf('\t')).split(' ')[2] ?? '');
  if (stages.length === 0) {
    return null;
  }
  return new Set(stages.flatMap((stage) => STAGE_SIDE[stage] ?? []));
}
