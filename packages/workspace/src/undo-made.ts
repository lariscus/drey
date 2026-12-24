/**
 * Undoing a copy or a move that failed. Another program, a sync client or the
 * owner may have saved a file into the new folder meanwhile, so nothing is
 * removed with all it holds: our own copies one by one, a folder only when it
 * is empty.
 */
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';

const nothing = (): undefined => undefined;

/** Removes the empty folders from `inner` up to `firstMade`, what `mkdir` gave back; stops at the first that holds something. */
export async function removeMadeFolders(inner: string, firstMade: string | undefined): Promise<void> {
  if (firstMade === undefined) {
    return;
  }
  const top = path.toNamespacedPath(firstMade);
  let dir = path.toNamespacedPath(inner);
  while (dir === top || dir.startsWith(top + path.sep)) {
    try {
      await fsp.rmdir(dir);
    } catch {
      return;
    }
    dir = path.dirname(dir);
  }
}

/** Makes the folder of `abs` and puts an entry there; when that fails, the folders made for it go again. */
export async function putInFolder(abs: string, put: () => Promise<void>): Promise<void> {
  const folder = path.dirname(abs);
  const firstMade = await fsp.mkdir(folder, { recursive: true });
  try {
    await put();
  } catch (error) {
    await removeMadeFolders(folder, firstMade);
    throw error;
  }
}

/** Copies a file or folder to a free place; a copy that failed halfway is taken away, an entry that stood there is not. */
export async function copyWhole(from: string, to: string): Promise<void> {
  const free = await fsp.lstat(to).then(() => false, () => true);
  try {
    await fsp.cp(from, to, { recursive: true, errorOnExist: true, force: false });
  } catch (error) {
    if (free && !isTaken(error)) {
      await removeCopied(from, to);
    }
    throw error;
  }
}

/** The copy met a file that is not its own: which of the others are, nobody can say. */
const isTaken = (error: unknown): boolean => /EEXIST$/.test(String((error as { code?: unknown } | null)?.code));

/** Removes from `to` what has its original in `from`. */
async function removeCopied(from: string, to: string): Promise<void> {
  const names = await fsp.readdir(from).catch(nothing);
  if (names === undefined) {
    if ((await fsp.lstat(from).catch(nothing)) !== undefined) {
      await fsp.unlink(to).catch(nothing);
    }
    return;
  }
  for (const name of names) {
    await removeCopied(path.join(from, name), path.join(to, name));
  }
  await fsp.rmdir(to).catch(nothing);
}
