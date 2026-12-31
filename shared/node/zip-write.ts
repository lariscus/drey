/** Writes a zip file of deflated entries. A twin of `scripts/dev-kit/plugin-tools/zip-write.mjs`, which is ESM and cannot be imported here. */
import { crc32, deflateRawSync } from 'node:zlib';

export interface NewEntry {
  /** With forward slashes. */
  readonly name: string;
  readonly data: Uint8Array | string;
}

const VERSION = 20;
const UTF8_NAMES = 0x0800;
const DEFLATED = 8;
/** 1 January 1980, the first day a zip can name: the archive depends on the files alone. */
const NO_DATE = 0x0021;

/** A number of `bytes` bytes, the lowest first. */
function word(value: number, bytes: number): Buffer {
  const buffer = Buffer.alloc(bytes);
  buffer.writeUIntLE(value, 0, bytes);
  return buffer;
}

/** The fields that stand alike before a file and in the directory: from the version needed to the length of the extra field. */
function headerOf(name: Buffer, data: Buffer, packed: Buffer): Buffer {
  const sizes = [word(crc32(data), 4), word(packed.length, 4), word(data.length, 4)];
  return Buffer.concat([word(VERSION, 2), word(UTF8_NAMES, 2), word(DEFLATED, 2), word(0, 2), word(NO_DATE, 2), ...sizes, word(name.length, 2), word(0, 2)]);
}

export function zipOf(entries: readonly NewEntry[]): Buffer {
  const files: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const [name, data] = [Buffer.from(entry.name, 'utf8'), Buffer.from(entry.data as string)];
    const packed = deflateRawSync(data);
    const header = headerOf(name, data, packed);
    const local = Buffer.concat([word(0x04034b50, 4), header, name, packed]);
    // After the header: the lengths and attributes nothing is said of, then where the file begins.
    directory.push(word(0x02014b50, 4), word(VERSION, 2), header, Buffer.alloc(10), word(offset, 4), name);
    files.push(local);
    offset += local.length;
  }
  const list = Buffer.concat(directory);
  const count = word(entries.length, 2);
  return Buffer.concat([...files, list, word(0x06054b50, 4), word(0, 4), count, count, word(list.length, 4), word(offset, 4), word(0, 2)]);
}
