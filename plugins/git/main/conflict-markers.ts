import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { GitRunner } from './git-runner';

/** A line git writes around the two sides of a conflict. `=======` alone is no sign: Markdown underlines headings with it. */
const MARKER = /^(?:<{7}|>{7}|\|{7})(?: |\r?$)/m;

/** The files in conflict among `paths` (relative to `cwd`, as the answer); no path means everything below `cwd`. */
export async function conflictedFiles(
  git: GitRunner,
  repo: { readonly cwd: string; readonly root: string },
  paths: readonly string[],
): Promise<string[]> {
  const targets = paths.length > 0 ? paths : ['.'];
  const out = await git.run(repo.cwd, ['ls-files', '--unmerged', '-z', '--', ...targets], { readOnly: true }, repo.root);
  // <mode> <object> <stage>\t<path>
  const files = out.split('\0').filter((record) => record !== '').map((record) => record.slice(record.indexOf('\t') + 1));
  return [...new Set(files)];
}

/** The files in conflict beside the vault, relative to the repository's root: a commit fails on them as well. */
export async function conflictsBeside(
  git: GitRunner,
  repo: { readonly root: string; readonly prefix: string },
): Promise<string[]> {
  if (repo.prefix === '') {
    return [];
  }
  const files = await conflictedFiles(git, { cwd: repo.root, root: repo.root }, []);
  return files.filter((file) => !file.startsWith(repo.prefix));
}

/**
 * Those of them that still hold conflict markers on disk. Staging such a file tells git that it is settled, and the
 * markers go into the commit.
 */
export async function filesWithMarkers(
  git: GitRunner,
  repo: { readonly cwd: string; readonly root: string },
  paths: readonly string[],
): Promise<string[]> {
  const files = await conflictedFiles(git, repo, paths);
  const texts = await Promise.all(files.map((file) => readFile(join(repo.cwd, file), 'utf8').catch(() => '')));
  return files.filter((_file, index) => MARKER.test(texts[index]));
}
