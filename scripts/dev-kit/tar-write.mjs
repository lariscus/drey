/** Writes a ustar archive that `tar-entries.mjs` and every other tar can read; the same files give the same bytes. */
const BLOCK = 512;

/** `files` is `[{ name, data }]`, names with forward slashes. */
export function tarOf(files) {
  const parts = files.flatMap(({ name, data }) => [headerOf(name, data.length), data, Buffer.alloc((BLOCK - (data.length % BLOCK)) % BLOCK)]);
  return Buffer.concat([...parts, Buffer.alloc(2 * BLOCK)]);
}

function headerOf(name, size) {
  const [prefix, rest] = splitName(name);
  const header = Buffer.alloc(BLOCK);
  const octal = (value, at, length) => header.write(value.toString(8).padStart(length - 1, '0'), at, 'latin1');
  header.write(rest, 0, 'utf8');
  octal(0o644, 100, 8);
  octal(0, 108, 8);
  octal(0, 116, 8);
  octal(size, 124, 12);
  octal(0, 136, 12); // no date: the archive depends on the files alone
  header.write('        0', 148, 'latin1'); // the checksum counts its own field as spaces; then the type, a plain file
  header.write('ustar\0' + '00', 257, 'latin1');
  header.write(prefix, 345, 'utf8');
  const sum = header.reduce((total, byte) => total + byte, 0);
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'latin1');
  return header;
}

/** ustar has 100 bytes for the end of a path and 155 for what stands before it. */
function splitName(name) {
  if (Buffer.byteLength(name) <= 100) return ['', name];
  for (let at = name.indexOf('/'); at >= 0; at = name.indexOf('/', at + 1)) {
    const [prefix, rest] = [name.slice(0, at), name.slice(at + 1)];
    if (Buffer.byteLength(rest) <= 100 && Buffer.byteLength(prefix) <= 155) return [prefix, rest];
  }
  throw new Error(`the path is too long for the archive: ${name}`);
}
