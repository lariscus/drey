/** The folders *New plugin…* works in, and how a project gets from one to its place. */
import { existsSync, readdirSync } from 'node:fs';
import { lstat, mkdir, readdir, rm, rmdir } from 'node:fs/promises';
import path from 'node:path';
import { i18n } from '../../shared/i18n';
import { isEntryInUseError, renameWithRetry } from '../../shared/node/held-files';

/** What a folder that a project is made in starts with; `mkdtemp` adds six signs. */
export const WORK_PREFIX = '.new-plugin-';

/** Whether something is at `folder` that a new workspace folder would meet. */
export function isTaken(folder: string): boolean {
  try {
    return existsSync(folder) && readdirSync(folder).length > 0;
  } catch {
    return true; // a file, or a folder that cannot be read
  }
}

/** Links in it, such as the one to the kit, go without what they lead to. */
export const dropFolder = (folder: string): Promise<void> => rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });

/** Whether the process that a leftover names still runs. */
export function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Drops what a Drey that was ended left: a real folder with the name `mkdtemp` gave it after `prefix`, and nothing else. */
export async function dropLeft(folder: string, prefix: string): Promise<void> {
  const name = path.basename(folder);
  const own = name.startsWith(prefix) && /^[A-Za-z0-9]{6}$/.test(name.slice(prefix.length));
  if (own && (await lstat(folder).catch(() => null))?.isDirectory() === true) {
    await dropFolder(folder);
  }
}

/**
 * Moves what is in `from` to `to`, a folder that is missing or empty. A rename of the whole folder would replace a file
 * that got this name meanwhile; making the folder does not.
 */
export async function moveInto(from: string, to: string): Promise<void> {
  try {
    await mkdir(to);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
      throw error;
    }
    if (isTaken(to)) {
      throw new Error(i18n.t('new_plugin.taken_folder'), { cause: error });
    }
  }
  const moved: string[] = [];
  try {
    for (const name of await readdir(from)) {
      await renamePatiently(path.join(from, name), path.join(to, name));
      moved.push(name);
    }
  } catch (error) {
    await Promise.all(moved.map((name) => dropFolder(path.join(to, name))));
    await rmdir(to).catch(() => undefined); // stays when somebody else put something in it
    throw error;
  }
}

const PAUSE_MS = 500;
const TRIES = 20;

/** A virus scanner still reads the thousands of new files: a folder of them cannot be renamed until it is through. */
async function renamePatiently(from: string, to: string): Promise<void> {
  for (let tried = 1; ; tried++) {
    try {
      return await renameWithRetry(from, to);
    } catch (error) {
      if (tried === TRIES || !isEntryInUseError(error)) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
    }
  }
}
