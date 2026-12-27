/** What drey-voice sends: `kind`, `id` and `length` as 32 bit numbers, then `length` bytes (`native/README.md`). */

export const FRAME_KINDS = ['ready', 'sound', 'end', 'stopped', 'failed'] as const;

export interface Frame {
  readonly kind: (typeof FRAME_KINDS)[number];
  readonly id: number;
  readonly content: Buffer;
}

const HEAD = 12;
/** Twenty seconds of sound; the program sends less than one at a time. */
const LONGEST = 1_000_000;

/** Puts frames together from whatever pieces the pipe gives. */
export class FrameReader {
  private kept: Buffer = Buffer.alloc(0);

  /** The frames that are whole now, or null when this is no stream of frames: nothing after it can be trusted. */
  take(chunk: Buffer): readonly Frame[] | null {
    this.kept = this.kept.length === 0 ? chunk : Buffer.concat([this.kept, chunk]);
    const frames: Frame[] = [];
    let at = 0;
    while (this.kept.length - at >= HEAD) {
      const kind = FRAME_KINDS[this.kept.readUInt32LE(at) - 1];
      const length = this.kept.readUInt32LE(at + 8);
      if (kind === undefined || length > LONGEST || (kind === 'sound' && length % 2 !== 0)) {
        return null;
      }
      if (this.kept.length - at < HEAD + length) {
        break;
      }
      frames.push({ kind, id: this.kept.readUInt32LE(at + 4), content: this.kept.subarray(at + HEAD, at + HEAD + length) });
      at += HEAD + length;
    }
    this.kept = this.kept.subarray(at);
    return frames;
  }
}
