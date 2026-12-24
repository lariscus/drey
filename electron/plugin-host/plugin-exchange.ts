/**
 * Puts a new version of an installed plugin in place of the old one. The folder also holds the settings of the
 * person and other data of the plugin, so at every moment one whole copy of them is on the disk:
 *
 * 1. the new folder is complete in `.staging-<id>`, that data included;
 * 2. the old folder is renamed to `.previous-<id>`;
 * 3. what the running plugin saved since step 1 is copied into the new folder;
 * 4. the new folder is renamed to `<id>`;
 * 5. `.previous-<id>` is removed.
 *
 * A step that fails is undone at once. What a crash cut off, `settleExchanges` finishes or undoes at the next start.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { retryWhileHeld } from '../safe-file';
import { addSaved, readFileList } from './plugin-data';

const STAGING_PREFIX = '.staging-';
const PREVIOUS_PREFIX = '.previous-';

type Log = (message: string) => void;

/** Where the new folder of a plugin is put together. */
export function stagingFolder(userRoot: string, id: string): string {
  return path.join(userRoot, STAGING_PREFIX + id);
}

/** Whether a plugin's folder holds an installed package, not only what a plugin of that id kept there. */
export function isPackage(folder: string): boolean {
  return fs.existsSync(path.join(folder, 'plugin.json'));
}

/** Steps 2 to 5; `refresh` does step 3. Rejects when the new folder could not take its place; the old one is then back in its own. */
export async function exchange(userRoot: string, id: string, refresh: (previous: string) => Promise<void>, log: Log): Promise<void> {
  const target = path.join(userRoot, id);
  const previous = path.join(userRoot, PREVIOUS_PREFIX + id);
  const replaces = fs.existsSync(target);
  if (replaces) {
    await rename(target, previous);
  }
  try {
    if (replaces) {
      await refresh(previous);
    }
    await rename(stagingFolder(userRoot, id), target);
  } catch (error) {
    if (replaces) {
      // When this fails too, the old folder waits under its other name for the next start.
      await putBack(previous, target).catch((undo: unknown) => log(`plugin "${id}": ${previous} is put back at the next start: ${String(undo)}`));
    }
    throw error;
  }
  await removeLeftover(previous, log);
}

/** Finishes or undoes every exchange that was cut off. Never rejects: a plugin it cannot settle is logged and stays as it is. */
export async function settleExchanges(userRoot: string, log: Log): Promise<void> {
  const names = await fs.promises.readdir(userRoot).catch(() => []);
  const ids = names.flatMap((name) => [PREVIOUS_PREFIX, STAGING_PREFIX].filter((prefix) => name.startsWith(prefix)).map((prefix) => name.slice(prefix.length)));
  for (const id of new Set(ids)) {
    await settleExchange(userRoot, id, log).catch((error: unknown) => log(`plugin "${id}": an interrupted install could not be settled: ${String(error)}`));
  }
}

/** Settles one plugin; rejects when that fails. */
export async function settleExchange(userRoot: string, id: string, log: Log): Promise<void> {
  const target = path.join(userRoot, id);
  const previous = path.join(userRoot, PREVIOUS_PREFIX + id);
  const staging = stagingFolder(userRoot, id);
  if (fs.existsSync(previous) && !isPackage(target)) {
    await putBack(previous, target);
    log(`plugin "${id}": an interrupted install was undone`);
  } else if (!fs.existsSync(target) && (await readFileList(staging)) !== null) {
    // The new folder is complete, and nothing else is left of the plugin.
    await rename(staging, target);
    log(`plugin "${id}": an interrupted install was finished`);
  }
  await removeLeftover(previous, log);
  await removeLeftover(staging, log);
}

/** Removes what an install left over, for a plugin that goes. Rejects when a folder stays: the next start would bring the plugin back from it. */
export async function clearLeftovers(userRoot: string, id: string): Promise<void> {
  for (const folder of [stagingFolder(userRoot, id), path.join(userRoot, PREVIOUS_PREFIX + id)]) {
    await fs.promises.rm(folder, { recursive: true, force: true });
  }
}

/** Renames an installed plugin's folder out of the way and answers its new path. Fails as a whole while a program runs from it. */
export async function takeOut(userRoot: string, id: string): Promise<string> {
  const removed = path.join(userRoot, `.removed-${id}-${Date.now()}`);
  await rename(path.join(userRoot, id), removed);
  return removed;
}

/** Undoes step 2. What the running plugin has saved under the plugin's name since then goes into the old folder first. */
async function putBack(previous: string, target: string): Promise<void> {
  if (fs.existsSync(target)) {
    await addSaved(target, previous);
    await fs.promises.rm(target, { recursive: true, force: true });
  }
  await rename(previous, target);
}

/** Tries again for a moment while another program, such as a virus scanner, holds a file of the folder. */
const rename = (from: string, to: string): Promise<void> => retryWhileHeld(() => fs.promises.rename(from, to));

/** Removes a folder nobody needs any more; one that is held stays for the next start. */
async function removeLeftover(folder: string, log: Log): Promise<void> {
  await fs.promises.rm(folder, { recursive: true, force: true }).catch((error: unknown) => log(`plugin: ${folder} is removed at the next start: ${String(error)}`));
}
