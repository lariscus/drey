import type { GitRunner } from './git-runner';

/**
 * Where the stash with this commit id stands in the list now (`stash@{n}`), or null when it is gone. git deletes a
 * stash by its place only, and another program can make one while the list is on screen, so the place is looked up
 * right before.
 */
export async function stashPlace(git: GitRunner, root: string, id: string): Promise<string | null> {
  const ids = (await git.run(root, ['stash', 'list', '--format=%H'], { readOnly: true })).split(/\r?\n/);
  const index = ids.indexOf(id);
  return index === -1 ? null : `stash@{${index}}`;
}
