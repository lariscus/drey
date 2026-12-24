import { readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';

/** The git directory of a found repository: `.git`, or the folder a linked worktree's `.git` file names. */
export async function gitDirOf(root: string): Promise<string> {
  const marker = join(root, '.git');
  const target = /^gitdir: (.+)$/m.exec(await readFile(marker, 'utf8').catch(() => ''))?.[1];
  return target === undefined ? marker : resolve(root, target.trim());
}

/**
 * ISO time of the last fetch, null for never. A linked worktree notes only its own fetches, and shares the fetched
 * branches with the main checkout: the newer note of the two counts.
 */
export async function lastFetchOf(gitDir: string): Promise<string | null> {
  const shared = (await readFile(join(gitDir, 'commondir'), 'utf8').catch(() => '')).trim();
  const folders = shared === '' ? [gitDir] : [gitDir, resolve(gitDir, shared)];
  const times = await Promise.all(folders.map((folder) => stat(join(folder, 'FETCH_HEAD')).then((found) => found.mtimeMs, () => 0)));
  const latest = Math.max(...times);
  return latest === 0 ? null : new Date(latest).toISOString();
}
