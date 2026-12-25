import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, promises as fsp } from 'node:fs';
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

/** SHA-256 of a file, as small hex. */
export async function sha256Of(file: string): Promise<string> {
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
}

/** The object in a JSON file; null when there is none, or it holds something else. */
export async function readObject(file: string): Promise<Readonly<Record<string, unknown>> | null> {
  try {
    const value: unknown = JSON.parse((await retryWhileHeld(() => fsp.readFile(file, 'utf8'))).replace(/^\uFEFF/, ''));
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export const isThere = (target: string): Promise<boolean> => fsp.stat(target).then(() => true, () => false);

/** SHA-256 over the names and the bytes of these files of a folder. */
export async function sha256OfFiles(folder: string, names: readonly string[]): Promise<string> {
  const hash = createHash('sha256');
  for (const name of names) {
    const bytes = await fsp.readFile(path.join(folder, name));
    hash.update(`${name}\0${bytes.length}\0`).update(bytes);
  }
  return hash.digest('hex');
}
