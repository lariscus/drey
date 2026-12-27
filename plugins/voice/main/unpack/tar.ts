/** The listed files out of a tar archive, as their bytes come by. Nothing else of the archive is looked at. */

const BLOCK = 512;
const PLAIN: readonly string[] = ['0', '\0'];

export interface TarFile {
  write(chunk: Uint8Array): void;
  end(): void;
}

export class Tar {
  private readonly head = new Uint8Array(BLOCK);
  private filled = 0;
  /** What is left of the entry that comes by, and of the zeros behind it. */
  private left = 0;
  private padding = 0;
  private file: TarFile | null = null;

  /** `open`: whether an entry is wanted; it is asked for each plain file, with the name the archive gives it. */
  constructor(private readonly open: (name: string, bytes: number) => TarFile | null) {}

  take(chunk: Uint8Array): void {
    let at = 0;
    while (at < chunk.length) {
      at += this.left > 0 ? this.content(chunk.subarray(at)) : this.padding > 0 ? this.skip(chunk.length - at) : this.header(chunk.subarray(at));
    }
  }

  private content(chunk: Uint8Array): number {
    const some = chunk.subarray(0, this.left);
    this.file?.write(some);
    this.left -= some.length;
    if (this.left === 0) {
      this.close();
    }
    return some.length;
  }

  private skip(count: number): number {
    const skipped = Math.min(count, this.padding);
    this.padding -= skipped;
    return skipped;
  }

  private header(chunk: Uint8Array): number {
    const some = chunk.subarray(0, BLOCK - this.filled);
    this.head.set(some, this.filled);
    this.filled += some.length;
    if (this.filled === BLOCK) {
      this.filled = 0;
      this.begin();
    }
    return some.length;
  }

  private begin(): void {
    const name = this.text(0, 100);
    if (name === '') {
      return; // the empty blocks at the end
    }
    const bytes = Number.parseInt(this.text(124, 12).trim() || '0', 8);
    if (!Number.isSafeInteger(bytes) || bytes < 0) {
      throw new Error('not a tar archive');
    }
    this.left = bytes;
    this.padding = (BLOCK - (bytes % BLOCK)) % BLOCK;
    const above = this.text(257, 5) === 'ustar' ? this.text(345, 155) : '';
    const plain = PLAIN.includes(String.fromCharCode(this.head[156]!));
    this.file = plain ? this.open(above === '' ? name : `${above}/${name}`, bytes) : null;
    if (bytes === 0) {
      this.close();
    }
  }

  private close(): void {
    this.file?.end();
    this.file = null;
  }

  private text(at: number, length: number): string {
    const field = this.head.subarray(at, at + length);
    const end = field.indexOf(0);
    return Buffer.from(end < 0 ? field : field.subarray(0, end)).toString('utf8');
  }
}
