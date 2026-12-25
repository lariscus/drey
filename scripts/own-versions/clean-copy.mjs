/**
 * A clean copy of one commit in a throw-away folder, with the installed packages of the checkout as real files.
 *
 * electron-builder leaves packages out when `node_modules` is a link, as it is in a worktree, so the packages are copied.
 * They are first held against the lock file of the commit: an installer never carries another package than the commit names.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28 }).trim();

/** Caches some tools keep in there. No package. */
const NO_PACKAGES = ['.cache', '.vite', '.vite-temp'];

/** What the installed packages have other than the lock file, as sentences. */
export function packagesAmiss(lock, versionOf) {
  return Object.entries(lock.packages)
    .filter(([place, { link, inBundle }]) => place.startsWith('node_modules/') && link !== true && inBundle !== true)
    .flatMap(([place, { version, optional, devOptional, peer }]) => {
      const installed = versionOf(place);
      if (installed === version) return [];
      if (installed === null) return optional || devOptional || peer ? [] : [`${place} ${version} is not installed`];
      return [`${place} is ${installed}, the commit names ${version}`];
    });
}

const versionIn = (root) => (place) => {
  const file = path.join(root, place, 'package.json');
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).version : null;
};

/** As `npm ci` leaves them: the project's own packages are links into it. */
function linkWorkspaces(copy, lock) {
  for (const [place, { link, resolved }] of Object.entries(lock.packages)) {
    const at = path.join(copy, place);
    if (link !== true || lstatSync(at, { throwIfNoEntry: false })) continue;
    mkdirSync(path.dirname(at), { recursive: true });
    symlinkSync(path.join(copy, resolved), at, 'junction');
  }
}

function copyPackages(from, to) {
  const { status, error } = spawnSync('robocopy', [from, to, '/E', '/XJ', '/MT:16', '/R:2', '/W:1', '/NFL', '/NDL', '/NJH', '/NJS', '/NP', '/XD', ...NO_PACKAGES.map((name) => path.join(from, name))], { stdio: 'ignore' });
  if (error !== undefined || status === null || status >= 8) throw new Error(`the packages could not be copied (robocopy ${error?.message ?? status})`);
}

/** Makes the copy and answers its folder. Never writes into the checkout or its packages. */
export function makeCleanCopy(repoRoot, commit) {
  const copy = mkdtempSync(path.join(os.tmpdir(), 'drey-version-'));
  try {
    git(repoRoot, 'clone', '--quiet', '--shared', '--no-checkout', repoRoot, copy);
    git(copy, 'checkout', '--quiet', '--detach', commit);
    const packages = realpathSync(path.join(repoRoot, 'node_modules'));
    const lock = JSON.parse(readFileSync(path.join(copy, 'package-lock.json'), 'utf8'));
    const amiss = packagesAmiss(lock, versionIn(path.dirname(packages)));
    if (amiss.length > 0) throw new Error(`the installed packages are not those of the commit, run npm ci first:\n  ${amiss.slice(0, 10).join('\n  ')}`);
    copyPackages(packages, path.join(copy, 'node_modules'));
    linkWorkspaces(copy, lock);
    return copy;
  } catch (error) {
    removeCopy(copy);
    throw error;
  }
}

/** Written anew by each build, the second with other line ends. Git does not look at them, so that the build does not call itself changed by hand. */
const WRITTEN_BY_BUILD = ['package.json', 'src/assets/licenses.json'];

/** Gives the copy its version. */
export function setVersion(copy, version) {
  const file = path.join(copy, 'package.json');
  const text = readFileSync(file, 'utf8');
  writeFileSync(file, text.replace(/"version": "[^"]+"/, `"version": "${version}"`));
  git(copy, 'update-index', '--assume-unchanged', ...WRITTEN_BY_BUILD);
}

export function removeCopy(copy) {
  rmSync(copy, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}
