import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * Whether a repository folder is a Git repository with no remote, and the branch it is on
 * (req-644b, Settings → the workspace's sources: *Git · main · no remote* and *Add remote…*).
 * Read from git's own files (`.git/HEAD`, `.git/config`) because the Settings state is built
 * synchronously and often; nothing is written. A worktree's `.git` file, a detached HEAD or an
 * unreadable config answer null: no *Add remote…* offered.
 */
export function localGitState(folder: string): { readonly branch: string } | null {
  const dir = path.join(folder, '.git');
  try {
    if (!fs.statSync(dir).isDirectory()) {
      return null;
    }
    const head = /^ref:\s*refs\/heads\/(.+)$/m.exec(fs.readFileSync(path.join(dir, 'HEAD'), 'utf8'));
    if (head === null) {
      return null;
    }
    const config = fs.readFileSync(path.join(dir, 'config'), 'utf8');
    return /^\s*\[remote\s+"/m.test(config) ? null : { branch: head[1].trim() };
  } catch {
    return null;
  }
}

/**
 * The addresses of a repository's remotes; null when the folder is no repository. A worktree and a submodule keep
 * theirs elsewhere: none is known of them.
 */
export function remoteUrls(folder: string): readonly string[] | null {
  const dir = path.join(folder, '.git');
  try {
    return fs.statSync(dir).isDirectory() ? remotesIn(fs.readFileSync(path.join(dir, 'config'), 'utf8')) : [];
  } catch {
    return fs.existsSync(dir) ? [] : null;
  }
}

/** A submodule's address stands in the same file, under its own section. */
function remotesIn(config: string): string[] {
  const sections = config.split(/^(?=\s*\[)/m).filter((section) => /^\s*\[remote\s/i.test(section));
  return sections.flatMap((section) => [...section.matchAll(/^\s*url\s*=\s*(.+?)\s*$/gim)].map((found) => found[1]!));
}

/**
 * The branch a repository's HEAD names and whether it has a commit yet (req-645): the branch a
 * repository joins its workspace with (never assumed `main`), and the empty clone's *No commit
 * yet* in Files. Read from `.git/HEAD`, `.git/refs/heads/` and `.git/packed-refs`, synchronously
 * like {@link localGitState}. A worktree's `.git` file or a detached HEAD answer null.
 */
export function gitHead(folder: string): { readonly branch: string; readonly unborn: boolean } | null {
  const dir = path.join(folder, '.git');
  try {
    if (!fs.statSync(dir).isDirectory()) {
      return null;
    }
    const head = /^ref:\s*refs\/heads\/(.+)$/m.exec(fs.readFileSync(path.join(dir, 'HEAD'), 'utf8'));
    if (head === null) {
      return null;
    }
    const branch = head[1].trim();
    return { branch, unborn: !hasRef(dir, `refs/heads/${branch}`) };
  } catch {
    return null;
  }
}

function hasRef(dir: string, ref: string): boolean {
  if (fs.existsSync(path.join(dir, ...ref.split('/')))) {
    return true;
  }
  try {
    return fs
      .readFileSync(path.join(dir, 'packed-refs'), 'utf8')
      .split(/\r?\n/)
      .some((line) => line.endsWith(` ${ref}`));
  } catch {
    return false;
  }
}
