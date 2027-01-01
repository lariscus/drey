import { createHash, randomUUID } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { UNFINISHED } from '../../packages/drey-service/src/runtime/runtime-folders';

/** A virus scanner holds what was just written for a moment. */
const RENAME_TRIES = 10;
const RENAME_PAUSE_MS = 200;

/** The files below `folder` by their relative names, in one order everywhere. Rejects at a link: what it leads to is another place's. */
export async function plainFilesBelow(folder: string, below = ''): Promise<readonly string[]> {
  const entries = await fsp.readdir(path.join(folder, below), { withFileTypes: true });
  const found = await Promise.all(
    entries.map((entry) => {
      const name = path.join(below, entry.name);
      if (entry.isDirectory()) {
        return plainFilesBelow(folder, name);
      }
      return entry.isFile() ? [name] : Promise.reject(new Error(`${path.join(folder, name)} is a link or no file`));
    }),
  );
  return found.flat().sort();
}

/** Files by the name they have in a version, each with the path it is read from. */
export type VersionFiles = ReadonlyMap<string, string>;

/** These files of `from` under their own names. */
export const filesOf = (from: string, names: readonly string[]): VersionFiles => new Map(names.map((name) => [name, path.join(from, name)]));

/** The hash over the names and the bytes of these files: a version's name. */
export async function contentHash(files: VersionFiles): Promise<string> {
  const hash = createHash('sha256');
  for (const [name, from] of [...files].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const bytes = await fsp.readFile(from);
    hash.update(`${name.split(path.sep).join('/')}\0${bytes.length}\0`).update(bytes);
  }
  return hash.digest('hex').slice(0, 16);
}

export interface RuntimeVersion {
  /** The runtime folder: a version is written in it under another name first, so it has the rights of the home. */
  readonly root: string;
  /** The version's own folder. */
  readonly folder: string;
  readonly write: (into: string) => Promise<void>;
  /** Whether the folder is whole; it may reject for one that is not. */
  readonly whole: (folder: string) => Promise<boolean>;
}

/** Puts a version there, or uses the one that is. An interrupted copy never bears the name of a version. */
export async function putVersion({ root, folder, write, whole }: RuntimeVersion): Promise<string> {
  const isWhole = (one: string): Promise<boolean> => whole(one).catch(() => false);
  if (await isWhole(folder)) {
    const now = new Date();
    await fsp.utimes(folder, now, now); // young again: the running service does not clean it away meanwhile
    return folder;
  }
  const unfinished = path.join(root, `${UNFINISHED}new-${randomUUID()}`);
  try {
    await fsp.mkdir(unfinished, { recursive: true });
    await write(unfinished);
    if (!(await isWhole(unfinished))) {
      throw new Error(`the copy for ${folder} is not whole`);
    }
    await fsp.mkdir(path.dirname(folder), { recursive: true });
    await moveAside(root, folder);
    await rename(unfinished, folder);
  } catch (error) {
    await fsp.rm(unfinished, { recursive: true, force: true }).catch(() => undefined);
    // Another Drey may have put the same version there meanwhile.
    if (!(await isWhole(folder))) {
      throw error;
    }
  }
  return folder;
}

/** A version that is not whole any more makes way; the service removes it later. */
async function moveAside(root: string, folder: string): Promise<void> {
  const there = await fsp.lstat(folder).catch(() => null);
  if (there !== null) {
    await rename(folder, path.join(root, `${UNFINISHED}gone-${randomUUID()}`));
  }
}

async function rename(from: string, to: string): Promise<void> {
  for (let left = RENAME_TRIES; ; left--) {
    try {
      return await fsp.rename(from, to);
    } catch (error) {
      if (left === 0 || !['EPERM', 'EACCES', 'EBUSY'].includes((error as NodeJS.ErrnoException).code ?? '')) {
        throw error;
      }
      await pause(RENAME_PAUSE_MS);
    }
  }
}
