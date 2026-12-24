/**
 * The sources a kit is built from: a copy of the checkout as it lies there, without Crew. The kit's Drey has no Crew
 * because its sources are not in this copy; nothing in Drey knows of it.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, realpathSync, rmSync, symlinkSync, unlinkSync } from 'node:fs';
import path from 'node:path';

/** Crew's folders. The sample plugin is copied, because the text keys are typed by it, and left out by the build itself. */
const LEFT_OUT = ['plugins/tickets/', 'packages/tickets-engine/', 'apps/mission-control/', 'libs/mission-ui/'];
/** No build step reads these. */
const NOT_BUILT = ['docs/', 'e2e/', 'specs/', '.claude/', '.github/'];
const STILL_READ = ['docs/manual/'];

/** Whether a file of the repository (forward slashes) goes into the copy. */
export function isCopied(file) {
  const starts = (folders) => folders.some((folder) => file.startsWith(folder));
  return !starts(LEFT_OUT) && (!starts(NOT_BUILT) || starts(STILL_READ));
}

/** The files git knows or would add, so an uncommitted change is in the kit too (its manifest says so). */
export function sourceFiles(repoRoot) {
  const listed = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: repoRoot, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (listed.status !== 0) throw new Error(`git ls-files failed: ${listed.stderr || listed.error}`);
  return [...new Set(listed.stdout.split('\0'))].filter((file) => file !== '' && isCopied(file) && existsSync(path.join(repoRoot, file)));
}

/** Copies the sources into `stage` and lends it the installed packages of the checkout. */
export function copySources(repoRoot, stage) {
  removeCopy(stage);
  for (const file of sourceFiles(repoRoot)) {
    const target = path.join(stage, file);
    mkdirSync(path.dirname(target), { recursive: true });
    cpSync(path.join(repoRoot, file), target);
  }
  symlinkSync(realpathSync(path.join(repoRoot, 'node_modules')), path.join(stage, 'node_modules'), 'junction');
}

/** Removes the copy; first of all the junction, so that nothing can reach the packages of the checkout through it. */
export function removeCopy(stage) {
  const lent = path.join(stage, 'node_modules');
  if (lstatSync(lent, { throwIfNoEntry: false })?.isSymbolicLink()) unlinkSync(lent);
  if (lstatSync(lent, { throwIfNoEntry: false })) throw new Error(`${lent} is a real folder: this is no copy the kit made, so it is left alone`);
  rmSync(stage, { recursive: true, force: true });
}
