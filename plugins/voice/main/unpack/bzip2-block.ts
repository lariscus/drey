import { broken, type Bits } from './bits';
import { codeLengths, Huffman } from './huffman';
import type { Sink } from './sink';

/** Symbols between two changes of the table. */
const GROUP = 50;
/** The symbols 0 and 1 count a run of the most recent byte. */
const RUN_B = 1;

/** One block of a bzip2 file: read, then turned back from its sorted order. Its memory serves every block. */
export class Bzip2Block {
  private readonly cells: Uint32Array;
  private readonly counts = new Int32Array(256);
  private size = 0;
  private start = 0;

  constructor(capacity: number) {
    this.cells = new Uint32Array(capacity);
  }

  read(bits: Bits): void {
    bits.take(16);
    bits.take(17); // the checksum, and a bit that is always 0
    this.start = bits.take(24);
    this.size = 0;
    this.counts.fill(0);
    this.symbols(bits);
    if (this.start >= this.size) {
      throw broken();
    }
    this.chain();
  }

  /** The bytes in their order; four equal ones are followed by how many more there are. */
  write(out: Sink): void {
    let at = this.cells[this.start]! >>> 8;
    let same = 0;
    let before = -1;
    for (let i = 0; i < this.size; i++) {
      const cell = this.cells[at]!;
      const byte = cell & 0xff;
      at = cell >>> 8;
      if (same === 4) {
        out.repeat(before, byte);
        same = 0;
        before = -1;
      } else {
        same = byte === before ? same + 1 : 1;
        before = byte;
        out.put(byte);
      }
    }
  }

  /** Every symbol of the block: a run of the most recent byte, or the place of another one among the recent ones. */
  private symbols(bits: Bits): void {
    const recent = usedBytes(bits);
    const count = bits.take(3);
    const selectors = selectorsOf(bits, count);
    const tables = Array.from({ length: count }, () => new Huffman(codeLengths(bits, recent.length + 2)));
    const last = recent.length + 1;
    let run = 0;
    let weight = 1;
    for (const selector of selectors) {
      const table = tables[selector]!;
      for (let left = GROUP; left > 0; left--) {
        const symbol = table.read(bits);
        if (symbol <= RUN_B) {
          run += weight << symbol;
          weight *= 2;
          this.fits(run);
          continue;
        }
        if (run > 0) {
          this.put(recent[0]!, run);
          run = 0;
          weight = 1;
        }
        if (symbol === last) {
          return;
        }
        this.put(toFront(recent, symbol - 1), 1);
      }
    }
    throw broken();
  }

  private put(byte: number, times: number): void {
    this.fits(times);
    this.cells.fill(byte, this.size, this.size + times);
    this.size += times;
    this.counts[byte]! += times;
  }

  private fits(more: number): void {
    if (this.size + more > this.cells.length) {
      throw broken();
    }
  }

  /** Each cell gets, above its byte, the place of the next one. */
  private chain(): void {
    let sum = 0;
    this.counts.forEach((count, byte) => {
      this.counts[byte] = sum;
      sum += count;
    });
    for (let i = 0; i < this.size; i++) {
      const at = this.counts[this.cells[i]! & 0xff]!++;
      this.cells[at]! |= i << 8;
    }
  }
}

function toFront(recent: Uint8Array, place: number): number {
  const byte = recent[place]!;
  recent.copyWithin(1, 0, place);
  recent[0] = byte;
  return byte;
}

/** The bytes that occur in the block, in order. */
function usedBytes(bits: Bits): Uint8Array {
  const rows = bits.take(16);
  const used: number[] = [];
  for (let row = 0; row < 16; row++) {
    const cells = (rows >> (15 - row)) & 1 ? bits.take(16) : 0;
    for (let cell = 0; cell < 16; cell++) {
      if ((cells >> (15 - cell)) & 1) {
        used.push(row * 16 + cell);
      }
    }
  }
  return Uint8Array.from(used);
}

/** Which table each group of symbols uses. */
function selectorsOf(bits: Bits, tables: number): Uint8Array {
  const selectors = new Uint8Array(bits.take(15));
  const recent = Uint8Array.from({ length: tables }, (_, index) => index);
  for (let i = 0; i < selectors.length; i++) {
    let place = 0;
    while (bits.take(1) === 1) {
      place += 1;
    }
    if (place >= tables) {
      throw broken();
    }
    selectors[i] = toFront(recent, place);
  }
  return selectors;
}
