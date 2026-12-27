const SIZE = 1 << 20;

/** Gathers single bytes and hands them on in chunks, each of which is used up before the next one. */
export class Sink {
  private readonly chunk = new Uint8Array(SIZE);
  private filled = 0;

  constructor(private readonly take: (chunk: Uint8Array) => void) {}

  put(byte: number): void {
    this.chunk[this.filled++] = byte;
    if (this.filled === SIZE) {
      this.flush();
    }
  }

  repeat(byte: number, times: number): void {
    for (let more = times; more > 0; more--) {
      this.put(byte);
    }
  }

  flush(): void {
    this.take(this.chunk.subarray(0, this.filled));
    this.filled = 0;
  }
}
