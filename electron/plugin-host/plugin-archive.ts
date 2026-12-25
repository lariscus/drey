/**
 * The zip of a plugin package: which of its paths may be written, and the reader.
 *
 * The reader is a TypeScript twin of the dependency-free central-directory
 * reader in `scripts/fetch-drawio.mjs` (kept in sync by eye; scripts are ESM
 * and cannot import from `electron/`).
 */
import { inflateRawSync } from 'node:zlib';

/** A plugin package is a convenience bundle, not a vendor image: bounded. */
export const MAX_ARCHIVE_BYTES = 256 * 1024 * 1024;
export const MAX_UNCOMPRESSED_BYTES = 1024 * 1024 * 1024;

/**
 * Archive-entry classification, stricter than `isSafeEntryPath` (which
 * governs manifest *references*): separators may be `/` or `\` (the
 * PowerShell interop wart), but a path must be plain and relative — no
 * absolute/drive forms, no `..`, no malformed `//`/`.` segments. Hidden
 * files and Finder's `__MACOSX` tree are junk, not grounds to refuse — a
 * plugin package has no legitimate use for either. So are the Node
 * module-type markers older builds and tutorial revisions dropped next to
 * the code (`package.json` at the root, in `main/`): a surviving
 * `{"type":"module"}` at the root would make the CommonJS main/shared
 * output parse as ESM and the plugin fail to load. The package format has
 * no use for a `package.json` (the manifest is `plugin.json`) — deeper
 * ones (bundled third-party content) are left untouched. Together with
 * the `plugin.json`-at-root rule this keeps every write inside the plugin
 * folder.
 */
export function classifyArchivePath(name: string): 'ok' | 'junk' | 'unsafe' {
  if (name === '' || name.startsWith('/') || /^[a-zA-Z]:/.test(name)) {
    return 'unsafe';
  }
  const segments = name.split(/[\\/]/);
  if (segments.some((s) => s === '' || s === '.' || s === '..')) {
    return 'unsafe';
  }
  if (segments[0] === '__MACOSX' || segments.some((s) => s.startsWith('.'))) {
    return 'junk';
  }
  const last = segments[segments.length - 1]!;
  const typeMarker =
    (segments.length === 1 && last === 'package.json') ||
    (segments.length === 2 && segments[0] === 'main' && last === 'package.json');
  if (typeMarker) {
    return 'junk';
  }
  return 'ok';
}

/** One file of a plugin package. */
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
 * Central-directory zip reader (twin of `scripts/fetch-drawio.mjs`): file
 * entries, stored or deflated, non-zip64. Throws on
 * anything else — the installer maps that to a typed error.
 */
export function* readZipEntries(buffer: Buffer): Generator<ArchiveEntry> {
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
    if (name.endsWith('/')) {
      continue;
    }
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const start = localOffset + 30 + localNameLength + localExtraLength;
    const raw = buffer.subarray(start, start + compressedSize);
    if (method !== 0 && method !== 8) {
      throw new Error(`unsupported zip compression method ${method} for ${name}`);
    }
    yield { name, data: method === 0 ? raw : inflateRawSync(raw), executable: (mode & OWNER_MAY_START) !== 0 };
  }
}
