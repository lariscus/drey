/**
 * The change a test run looks at (req-354; shared since req-992 by
 * `test:affected`, `test:plugins` and `test:plugin`): the commits since the base plus uncommitted
 * and untracked files. Base (`chooseBase`): the fork point, the merge-base with `main` (then
 * `origin/main`); a branch name given becomes its merge-base with HEAD too, anything else given (a SHA) is taken as it is.
 */
import { spawnSync } from 'node:child_process';

/** stdout of a git command in `repoRoot`, or null when it failed. Reads only: no optional index refresh. */
export function git(repoRoot, ...gitArgs) {
  const r = spawnSync('git', gitArgs, {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
  });
  return r.status === 0 ? r.stdout.trim() : null;
}

/** The branches whose merge-base with HEAD is the base when none is given, in order. */
export const BASE_BRANCHES = ['main', 'origin/main'];

const isBranch = (gitFn, ref) =>
  gitFn('show-ref', '--verify', '--quiet', `refs/heads/${ref}`) !== null || gitFn('show-ref', '--verify', '--quiet', `refs/remotes/${ref}`) !== null;

/**
 * `{ base, how }`, or null when no candidate is there. `gitFn(...args)` is git's stdout or null. A
 * branch name compares against the point HEAD forked from it, never its tip (the tip carries every
 * merge since the fork, read as reverted); a SHA or other ref is taken as given.
 */
export function chooseBase(explicit, gitFn) {
  if (explicit) {
    if (!isBranch(gitFn, explicit)) return { base: explicit, how: `${explicit} as given` };
    const mergeBase = gitFn('merge-base', 'HEAD', explicit);
    return mergeBase ? { base: mergeBase, how: `merge-base with ${explicit} (the argument)` } : { base: explicit, how: `${explicit} as given (no merge-base with HEAD)` };
  }
  for (const ref of BASE_BRANCHES) {
    const mergeBase = gitFn('merge-base', 'HEAD', ref);
    if (mergeBase) return { base: mergeBase, how: `merge-base with ${ref}` };
  }
  return null;
}

/** `{ base, how }` for the repo, or null when none of the integration refs is there. */
export function resolveBaseChoice(repoRoot, explicitBase) {
  return chooseBase(explicitBase, (...a) => git(repoRoot, ...a));
}

/** The base ref, or null when none of the integration refs is there. */
export function resolveBase(repoRoot, explicitBase) {
  return resolveBaseChoice(repoRoot, explicitBase)?.base ?? null;
}

/** `{ changed, deleted }`: Sets of repo-relative paths since `base`, the working tree included. */
export function changedSince(repoRoot, base) {
  const changed = new Set();
  const deleted = new Set();
  for (const line of (git(repoRoot, 'diff', '--name-status', '--no-renames', base) ?? '').split('\n').filter(Boolean)) {
    const [status, file] = line.split('\t');
    changed.add(file);
    if (status === 'D') deleted.add(file);
  }
  for (const file of (git(repoRoot, 'ls-files', '--others', '--exclude-standard') ?? '').split('\n').filter(Boolean)) changed.add(file);
  return { changed, deleted };
}
