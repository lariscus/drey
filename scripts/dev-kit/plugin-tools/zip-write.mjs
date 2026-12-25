/** Writes a zip whose entries carry Unix modes, on every system the same: the same files give the same bytes. */
import { crc32, deflateRawSync } from 'node:zlib';

const UNIX = 3 << 8;
const VERSION = 20;
const UTF8_NAMES = 0x0800;
const DEFLATED = 8;
/** 1 January 1980, the first day a zip can name: the archive depends on the files alone. */
const NO_DATE = 0x0021;
const MAX_ENTRIES = 0xffff;

/** How a program begins: a script, ELF (Linux) and Mach-O (macOS). Windows keeps no execute bit, so the content says it. */
const PROGRAMS = ['2321', '7f454c46', 'cffaedfe', 'cefaedfe', 'cafebabe'];

export const isProgram = (data, mode = 0) => (process.platform !== 'win32' && (mode & 0o100) !== 0) || PROGRAMS.some((start) => data.subarray(0, 4).toString('hex').startsWith(start));

/** `entries` is `[{ name, data, executable }]`, names with forward slashes. */
export function zipOf(entries) {
  if (entries.length > MAX_ENTRIES) throw new Error(`A package holds at most ${MAX_ENTRIES} files, this one has ${entries.length}.`);
  const files = [];
  const directory = [];
  let offset = 0;
  for (const { name, data, executable } of entries) {
    const packed = deflateRawSync(data);
    const about = headerOf(Buffer.from(name, 'utf8'), data, packed);
    const local = Buffer.concat([word(0x04034b50, 4), about.shared, about.name, packed]);
    const mode = executable ? 0o100755 : 0o100644;
    // After the shared part: comment, disk, inner attributes, then the mode in the upper half of the outer ones.
    directory.push(word(0x02014b50, 4), word(UNIX | VERSION, 2), about.shared, word(0, 6), word(mode * 0x10000, 4), word(offset, 4), about.name);
    files.push(local);
    offset += local.length;
  }
  const list = Buffer.concat(directory);
  const end = [word(0x06054b50, 4), word(0, 4), word(entries.length, 2), word(entries.length, 2), word(list.length, 4), word(offset, 4), word(0, 2)];
  return Buffer.concat([...files, list, ...end]);
}

/** The fields that stand alike before a file and in the directory: from the version needed to the length of the extra field. */
function headerOf(name, data, packed) {
  const sizes = [word(crc32(data), 4), word(packed.length, 4), word(data.length, 4)];
  const shared = Buffer.concat([word(VERSION, 2), word(UTF8_NAMES, 2), word(DEFLATED, 2), word(0, 2), word(NO_DATE, 2), ...sizes, word(name.length, 2), word(0, 2)]);
  return { name, shared };
}

/** A number of `bytes` bytes, the lowest first. */
function word(value, bytes) {
  const buffer = Buffer.alloc(bytes);
  buffer.writeUIntLE(value, 0, bytes);
  return buffer;
}
