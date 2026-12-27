import { broken, type Bits } from './bits';

const LONGEST = 20;
/** Codes up to this length are found with one look; nearly all are. */
const QUICK = 10;

/** The codes of one table of a bzip2 block. */
export class Huffman {
  /** By the next QUICK bits: the symbol and, below it, the length of its code; 0 = a longer code. */
  private readonly quick = new Uint16Array(1 << QUICK);
  private readonly limit = new Int32Array(LONGEST + 1).fill(-1);
  private readonly base = new Int32Array(LONGEST + 1);
  private readonly symbols: number[] = [];

  constructor(lengths: Uint8Array) {
    let code = 0;
    for (let length = 1; length <= LONGEST; length++) {
      this.base[length] = this.symbols.length - code;
      for (let symbol = 0; symbol < lengths.length; symbol++) {
        if (lengths[symbol] === length) {
          this.symbols.push(symbol);
          this.learn(symbol, code, length);
          code += 1;
        }
      }
      this.limit[length] = code - 1;
      code <<= 1;
    }
  }

  read(bits: Bits): number {
    const found = this.quick[bits.peek(QUICK)]!;
    if (found === 0) {
      return this.long(bits);
    }
    bits.drop(found & 31);
    return found >> 5;
  }

  private learn(symbol: number, code: number, length: number): void {
    if (length <= QUICK) {
      this.quick.fill((symbol << 5) | length, code << (QUICK - length), (code + 1) << (QUICK - length));
    }
  }

  private long(bits: Bits): number {
    for (let length = QUICK + 1; length <= LONGEST; length++) {
      const code = bits.peek(length);
      if (code <= this.limit[length]!) {
        bits.drop(length);
        return this.symbols[this.base[length]! + code] ?? fail();
      }
    }
    return fail();
  }
}

/** The lengths of the codes, each told as its difference from the one before. */
export function codeLengths(bits: Bits, symbols: number): Uint8Array {
  const lengths = new Uint8Array(symbols);
  let length = bits.take(5);
  for (let symbol = 0; symbol < symbols; symbol++) {
    while (bits.take(1) === 1) {
      length += bits.take(1) === 1 ? -1 : 1;
    }
    if (length < 1 || length > LONGEST) {
      throw broken();
    }
    lengths[symbol] = length;
  }
  return lengths;
}

function fail(): never {
  throw broken();
}
