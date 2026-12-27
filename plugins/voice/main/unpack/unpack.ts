/**
 * The listed files out of an archive, under names of Drey's own. No path of the archive is used, and a file that is not
 * the listed one, by its size and its SHA-256, ends it all.
 */
import { createHash } from 'node:crypto';
import { closeSync, createReadStream, openSync, readSync, writeSync } from 'node:fs';
import path from 'node:path';
import { createGunzip } from 'node:zlib';
import type { ListedArchive, ListedEntry } from '../listening/recognition-list';
import { bunzip } from './bunzip';
import { Tar, type TarFile } from './tar';

const CHUNK = 1 << 20;

class Writing implements TarFile {
  private readonly hash = createHash('sha256');
  private readonly file: number;

  constructor(
    private readonly entry: ListedEntry,
    folder: string,
    private readonly wrote: (bytes: number) => void,
    private readonly whole: () => void,
  ) {
    this.file = openSync(path.join(folder, entry.name), 'wx');
  }

  write(chunk: Uint8Array): void {
    this.hash.update(chunk);
    for (let at = 0; at < chunk.length; ) {
      at += writeSync(this.file, chunk, at);
    }
    this.wrote(chunk.length);
  }

  end(): void {
    closeSync(this.file);
    if (this.hash.digest('hex') !== this.entry.sha256) {
      throw new Error(`${this.entry.name} is not the listed file`);
    }
    this.whole();
  }
}

/** Writes the listed files of `archive` into `folder`; `wrote` hears of every stretch. Throws when one is missing or another file. */
export async function unpack(archive: ListedArchive, from: string, folder: string, wrote: (bytes: number) => void): Promise<void> {
  const wanted = new Map(archive.entries.map((entry) => [entry.entry, entry]));
  const tar = new Tar((name, bytes) => {
    const entry = wanted.get(name);
    return entry === undefined || entry.bytes !== bytes ? null : new Writing(entry, folder, wrote, () => wanted.delete(name));
  });
  if (archive.packed === 'gzip') {
    for await (const chunk of createReadStream(from).pipe(createGunzip())) {
      tar.take(chunk as Buffer);
    }
  } else {
    const file = openSync(from, 'r');
    try {
      const chunk = Buffer.alloc(CHUNK);
      bunzip(() => chunk.subarray(0, readSync(file, chunk, 0, CHUNK, null)), (bytes) => tar.take(bytes), () => wanted.size === 0);
    } finally {
      closeSync(file);
    }
  }
  if (wanted.size > 0) {
    throw new Error(`the archive does not hold ${[...wanted.values()].map(({ name }) => name).join(', ')}`);
  }
}
