import { isUtf8 } from 'node:buffer';
import { promises as fsp, type Stats } from 'node:fs';
import * as path from 'node:path';
import { errorCode, retryWhileHeld, tempPathOf } from '../packages/workspace/src/atomic-note-write';

/** Where a file goes that is about to be replaced. */
export interface VersionKeeper {
  /** Puts the text into the note history; false when the history does not hold it (no note, too large, switched off). */
  keepText(content: string): Promise<boolean>;
  /** The recycle bin; rejects on a volume without one. */
  trashItem(file: string): Promise<void>;
}

async function statsOf(file: string): Promise<Stats | null> {
  try {
    return await fsp.lstat(file);
  } catch (error) {
    if (errorCode(error) === 'ENOENT' || errorCode(error) === 'ENOTDIR') {
      return null;
    }
    throw error;
  }
}

/** Whether every folder between `root` and the file is one, or not there yet: a link or a file there would be replaced with it. */
async function foldersOnly(file: string, root: string): Promise<boolean> {
  const parts = path.relative(root, path.dirname(file)).split(path.sep).filter((part) => part !== '');
  let folder = root;
  for (const part of parts) {
    folder = path.join(folder, part);
    const stats = await statsOf(folder);
    if (stats === null) {
      return true;
    }
    if (!stats.isDirectory()) {
      return false;
    }
  }
  return true;
}

/** Puts the copy where the file was; if another program keeps the place, the error says where the text is. */
async function putBack(copy: string, file: string): Promise<void> {
  try {
    await retryWhileHeld(() => fsp.rename(copy, file));
  } catch (error) {
    throw new Error(`"${path.basename(file)}" could not be put back in its place, because another program holds it. Its text is in ${copy}.`, { cause: error });
  }
}

/**
 * Keeps `file` as it is now, before another program (git) replaces it: its text in the note history, else the file
 * itself in the recycle bin, where it can be put back to its place. The file stays where it is. False when neither
 * took it, or when something else stands in place of a folder below `root` (the vault): then it must not be replaced.
 */
export async function keepVersionOf(file: string, keeper: VersionKeeper, root: string): Promise<boolean> {
  if (!(await foldersOnly(file, root))) {
    return false;
  }
  const stats = await statsOf(file);
  if (stats === null) {
    return true; // nothing there that could be lost
  }
  if (!stats.isFile()) {
    return false;
  }
  const bytes = await fsp.readFile(file);
  if (isUtf8(bytes) && (await keeper.keepText(bytes.toString('utf8')))) {
    return true;
  }
  // The bin takes the file itself, since only that one comes back to its own place; a copy stands in for it.
  const copy = tempPathOf(file);
  await fsp.copyFile(file, copy);
  try {
    await keeper.trashItem(file);
  } catch {
    await fsp.rm(copy, { force: true });
    return false;
  }
  await putBack(copy, file);
  return true;
}
