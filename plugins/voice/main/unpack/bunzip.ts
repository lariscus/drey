/**
 * Unpacks bzip2, which Node cannot. The checksums inside the format are not looked at: the packed file and every file
 * taken out of it are checked against the list by their SHA-256.
 */
import { Bits, broken } from './bits';
import { Bzip2Block } from './bzip2-block';
import { Sink } from './sink';

const HEAD = 0x425a68;
const BLOCK = 0x314159265359;
const END = 0x177245385090;

/** Hands the unpacked bytes to `take`, as long as it wants more. `next`: the packed ones, an empty chunk at the end. */
export function bunzip(next: () => Uint8Array, take: (chunk: Uint8Array) => void, enough: () => boolean = () => false): void {
  const bits = new Bits(next);
  const level = bits.take(24) === HEAD ? bits.take(8) - 0x30 : 0;
  if (level < 1 || level > 9) {
    throw broken();
  }
  const block = new Bzip2Block(level * 100_000);
  const out = new Sink(take);
  let mark = markOf(bits);
  for (; mark === BLOCK && !enough(); mark = markOf(bits)) {
    block.read(bits);
    block.write(out);
  }
  if (mark !== END && mark !== BLOCK) {
    throw broken();
  }
  out.flush();
}

const markOf = (bits: Bits): number => bits.take(24) * 0x1000000 + bits.take(24);
