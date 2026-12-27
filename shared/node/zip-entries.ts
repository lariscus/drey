/**
 * A reader for zip files: the central directory, stored or deflated entries, no zip64. A twin of the reader in
 * `scripts/zip-entries.mjs`, kept in sync by eye: scripts are ESM and cannot import from here.
 */
import { inflateRawSync } from 'node:zlib';

/** One file of a zip. */
export interface ArchiveEntry {
  readonly name: string;
  readonly data: Buffer;
  /** Its owner may start it: a program or a script. Only a zip that names Unix modes says so. */
  readonly executable: boolean;
}

/** The systems a zip can come from whose entries carry a Unix mode: Unix and macOS. */
const UNIX_MODES: readonly number[] = [3, 19];
const OWNER_MAY_START = 0o100;

/**
 * The files of the zip. Throws on what it cannot read. With `room` only the entries it gives a size for are unpacked,
 * and one that grows beyond that size throws.
 */
export function* readZipEntries(buffer: Buffer, room?: (name: string) => number | null): Generator<ArchiveEntry> {
  const END_SIGNATURE = 0x06054b50;
  let end = buffer.length - 22;
  while (end >= 0 && buffer.readUInt32LE(end) !== END_SIGNATURE) {
    end--;
  }
  if (end < 0) {
    throw new Error('not a zip archive (no end-of-central-directory record)');
  }
  const count = buffer.readUInt16LE(end + 10);
  let offset = buffer.readUInt32LE(end + 16);
  for (let i = 0; i < count; i++) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error('corrupt zip central directory');
    }
    const mode = UNIX_MODES.includes(buffer.readUInt8(offset + 5)) ? buffer.readUInt16LE(offset + 40) : 0;
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength);
    offset += 46 + nameLength + extraLength + commentLength;
    const most = room?.(name);
    if (name.endsWith('/') || most === null) {
      continue;
    }
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const start = localOffset + 30 + localNameLength + localExtraLength;
    const raw = buffer.subarray(start, start + compressedSize);
    if (method !== 0 && method !== 8) {
      throw new Error(`unsupported zip compression method ${method} for ${name}`);
    }
    yield { name, data: method === 0 ? raw : inflateRawSync(raw, most === undefined ? {} : { maxOutputLength: most }), executable: (mode & OWNER_MAY_START) !== 0 };
  }
}
