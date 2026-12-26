import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, promises as fsp, type Dirent } from 'node:fs';
import * as path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { retryWhileHeld } from '../safe-file';

/**
 * The steps on the disk that a cut may fall between. Every one leaves a file or a folder whole: a new one is written
 * under another name first and then renamed. A test takes the place of this to stop between any two of them.
 */
export interface VersionDisk {
  /** Puts `text` in place of the file. */
  write(file: string, text: string): Promise<void>;
  /** Puts a copy of `from` in place of `to`. */
  copy(from: string, to: string): Promise<void>;
  /** Renames a file or a folder; a file that is there is replaced. */
  move(from: string, to: string): Promise<void>;
  /** Removes a file or a folder, also one that is not there. */
  remove(target: string): Promise<void>;
}

const beside = (file: string): string => path.join(path.dirname(file), `.${path.basename(file)}.${randomBytes(4).toString('hex')}.tmp`);

const move = (from: string, to: string): Promise<void> => retryWhileHeld(() => fsp.rename(from, to));

/** Flushed before it is renamed, so that a power cut finds either the old file or the whole new one. */
async function put(to: string, fill: (temporary: string) => Promise<void>): Promise<void> {
  await fsp.mkdir(path.dirname(to), { recursive: true });
  const temporary = beside(to);
  try {
    await fill(temporary);
    const handle = await fsp.open(temporary, 'r+');
    await handle.sync().finally(() => handle.close());
    await move(temporary, to);
  } catch (error) {
    await fsp.rm(temporary, { force: true }).catch(() => undefined);
    throw error;
  }
}

export const versionDisk: VersionDisk = {
  write: (file, text) => put(file, (temporary) => fsp.writeFile(temporary, text)),
  copy: (from, to) => put(to, (temporary) => retryWhileHeld(() => fsp.copyFile(from, temporary))),
  move,
  remove: (target) => fsp.rm(target, { recursive: true, force: true }),
};

/**
 * A file that is there and does not say what it holds: another program has it, the disk fails, or it is damaged. What it
 * would say is unknown, so nothing is deleted, overwritten or called good because of it.
 */
export class UnreadableError extends Error {
  constructor(readonly file: string, why: unknown) {
    super(`${file} cannot be read: ${why instanceof Error ? why.message : String(why)}`, { cause: why });
  }
}

/** It could be read, and it is no note of this Drey: waiting does not help. */
export class DamagedError extends UnreadableError {}

/** A change was left for the next start: until then what runs belongs to no version, so nothing may be noted of it. */
export class UnfinishedError extends UnreadableError {}

/** For a `catch`: false when something cannot be read, and any other error goes on. */
export function onlyUnreadable(error: unknown): false {
  if (error instanceof UnreadableError) {
    return false;
  }
  throw error;
}

/** What `read` answers; null only when `target` is not there. */
async function known<T>(target: string, read: () => Promise<T>): Promise<T | null> {
  try {
    return await retryWhileHeld(read);
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) {
      return null;
    }
    throw new UnreadableError(target, error);
  }
}

/** SHA-256 of a file, as small hex. */
export async function sha256Of(file: string): Promise<string> {
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
}

/** The checksum of a file that may not be there: null then. */
export const sumOf = (file: string): Promise<string | null> => known(file, () => sha256Of(file));

/** The object in a JSON file; null when there is no file. */
export async function readObject(file: string): Promise<Readonly<Record<string, unknown>> | null> {
  const text = await known(file, () => fsp.readFile(file, 'utf8'));
  if (text === null) {
    return null;
  }
  let value: unknown;
  try {
    value = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new DamagedError(file, error);
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new DamagedError(file, 'it holds something else');
  }
  return value as Record<string, unknown>;
}

export const isThere = async (target: string): Promise<boolean> => (await known(target, () => fsp.stat(target))) !== null;

/** What lies in a folder; empty when there is none. */
export const entriesOf = async (folder: string): Promise<readonly Dirent[]> => (await known(folder, () => fsp.readdir(folder, { withFileTypes: true }))) ?? [];

/** The sum over a folder of files; null when the folder or one of them is not there. */
export const sumOfFiles = (folder: string, names: () => Promise<readonly string[]>): Promise<string | null> => known(folder, async () => sha256OfFiles(folder, await names()));

/** SHA-256 over the names and the bytes of these files of a folder. The helper outside Drey counts the same way. */
export async function sha256OfFiles(folder: string, names: readonly string[]): Promise<string> {
  const hash = createHash('sha256');
  for (const name of names) {
    const bytes = await fsp.readFile(path.join(folder, name));
    hash.update(`${name}\0${bytes.length}\0`).update(bytes);
  }
  return hash.digest('hex');
}
