/**
 * A small ustar reader for the release archives `fetch-dk.mjs` unpacks -- no
 * dependencies. It reads plain files only and throws at anything else (a
 * link, a folder, a pax or GNU header, a damaged block) instead of guessing.
 */
const BLOCK = 512;

/** Yields `{ name, data }` for every file of an uncompressed ustar archive. */
export function* tarEntries(buffer) {
  let offset = 0;
  while (true) {
    const header = blockAt(buffer, offset);
    if (header.every((byte) => byte === 0)) {
      return;
    }
    const { name, size } = readHeader(header);
    const start = offset + BLOCK;
    if (start + size > buffer.length) {
      throw new Error(`the tar archive ends inside ${name}`);
    }
    yield { name, data: buffer.subarray(start, start + size) };
    offset = start + Math.ceil(size / BLOCK) * BLOCK;
  }
}

function blockAt(buffer, offset) {
  if (offset + BLOCK > buffer.length) {
    throw new Error('the tar archive ends without its end mark');
  }
  return buffer.subarray(offset, offset + BLOCK);
}

function readHeader(header) {
  if (text(header, 257, 6) !== 'ustar' || text(header, 263, 2) !== '00') {
    throw new Error('not a ustar archive');
  }
  // The checksum counts its own field as spaces.
  const sum = header.reduce((total, byte, i) => total + (i >= 148 && i < 156 ? 0x20 : byte), 0);
  if (sum !== octal(header, 148, 8)) {
    throw new Error('corrupt tar header (checksum)');
  }
  const prefix = text(header, 345, 155);
  const name = `${prefix === '' ? '' : `${prefix}/`}${text(header, 0, 100)}`;
  const type = String.fromCharCode(header[156]);
  if (type !== '0' && type !== '\0') {
    throw new Error(`unsupported tar entry type ${JSON.stringify(type)} for ${name}`);
  }
  return { name, size: octal(header, 124, 12) };
}

/** A NUL-terminated text field. */
function text(header, start, length) {
  const field = header.toString('utf8', start, start + length);
  const end = field.indexOf('\0');
  return end === -1 ? field : field.slice(0, end);
}

function octal(header, start, length) {
  const digits = text(header, start, length).trim();
  if (!/^[0-7]+$/.test(digits)) {
    throw new Error(`corrupt tar header (number ${JSON.stringify(digits)})`);
  }
  return Number.parseInt(digits, 8);
}
