export const broken = (): Error => new Error('not a whole bzip2 file');

/** More bytes than any look ahead reads behind the end. */
const BEHIND = 8;

/** Reads a stream bit by bit, the highest bit of a byte first. */
export class Bits {
  private chunk: Uint8Array = new Uint8Array(0);
  private at = 0;
  private held = 0;
  private count = 0;
  private behind = 0;

  /** `next` answers an empty chunk at the end. */
  constructor(private readonly next: () => Uint8Array) {}

  /** The next `n` bits, at most 24, without taking them. Behind the end there are zeros. */
  peek(n: number): number {
    while (this.count < n) {
      if (this.at === this.chunk.length) {
        this.chunk = this.next();
        this.at = 0;
      }
      this.held = (this.held << 8) | (this.chunk.length === 0 ? this.zero() : this.chunk[this.at++]!);
      this.count += 8;
    }
    return (this.held >>> (this.count - n)) & ((1 << n) - 1);
  }

  drop(n: number): void {
    this.count -= n;
  }

  take(n: number): number {
    const value = this.peek(n);
    this.count -= n;
    return value;
  }

  private zero(): number {
    this.behind += 1;
    if (this.behind > BEHIND) {
      throw broken();
    }
    return 0;
  }
}
