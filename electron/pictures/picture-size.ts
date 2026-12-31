/** How large a picture is, read from the first bytes of its file: before anything is decoded. */

/**
 * The most points of a picture that is opened, and of one picture in a PDF. A decoded point takes four bytes; at this size
 * the window took 280 MB for a PNG and 620 MB for the same picture in a PDF. The largest camera pictures in common use
 * (50 million points) and an A4 page scanned at 600 dpi (35 million) are below.
 */
export const PICTURE_MAX_POINTS = 64_000_000;

/** What a picture's file says of it. */
export interface PictureSize {
  readonly kind: 'png' | 'gif' | 'webp' | 'jpeg';
  readonly width: number;
  readonly height: number;
}

type Sides = readonly [width: number, height: number];

const png = (b: Buffer): Sides => [b.readUInt32BE(16), b.readUInt32BE(20)];
const gif = (b: Buffer): Sides => [b.readUInt16LE(6), b.readUInt16LE(8)];

function webp(b: Buffer): Sides | null {
  switch (b.toString('latin1', 12, 16)) {
    case 'VP8X':
      return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
    case 'VP8L': {
      const bits = b.readUInt32LE(21);
      return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
    }
    case 'VP8 ':
      return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
    default:
      return null;
  }
}

/** The markers of a JPEG that begin a frame, with its size. */
const isFrame = (marker: number): boolean => marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);

function jpeg(b: Buffer): Sides | null {
  for (let at = 2; at + 9 <= b.length; ) {
    if (b[at] !== 0xff) {
      return null;
    }
    const marker = b[at + 1]!;
    if (marker === 0xff) {
      at += 1;
    } else if (isFrame(marker)) {
      return [b.readUInt16BE(at + 7), b.readUInt16BE(at + 5)];
    } else {
      at += 2 + b.readUInt16BE(at + 2);
    }
  }
  return null;
}

/** The size of a PNG, JPEG, GIF or WebP; null for anything else. */
export function pictureSize(file: Uint8Array): PictureSize | null {
  const bytes = Buffer.from(file.buffer, file.byteOffset, file.byteLength);
  if (bytes.length < 30) {
    return null;
  }
  const begins = (text: string, at = 0): boolean => bytes.toString('latin1', at, at + text.length) === text;
  const of = (kind: PictureSize['kind'], sides: Sides | null): PictureSize | null => (sides === null ? null : { kind, width: sides[0], height: sides[1] });
  if (begins('\x89PNG\r\n\x1a\n')) {
    return of('png', png(bytes));
  }
  if (begins('GIF8')) {
    return of('gif', gif(bytes));
  }
  if (begins('RIFF') && begins('WEBP', 8)) {
    return of('webp', webp(bytes));
  }
  return begins('\xff\xd8') ? of('jpeg', jpeg(bytes)) : null;
}

/** Its points. */
export function pointsOf(file: Uint8Array): number | null {
  const size = pictureSize(file);
  return size === null ? null : size.width * size.height;
}
