/**
 * The thumbnail Blender stores in a .blend file (req-637, the info card).
 *
 * A .blend starts with a header and continues with blocks; the thumbnail is
 * the `TEST` block near the start: two int32 (width, height) and
 * width × height RGBA pixels, bottom row first. Two header layouts exist:
 *
 * - legacy (up to 4.x): `BLENDER` + `_`/`-` (4/8-byte pointers) + `v`/`V`
 *   (little/big endian) + 3 version digits — 12 bytes; a block head is
 *   code, len int32, old pointer, sdna int32, nr int32 (20 or 24 bytes);
 * - v1 (5.x): `BLENDER` + header size `17` + `-` + format `01` + `v` +
 *   4 version digits — 17 bytes; a block head is code, sdna int32,
 *   old uint64, len int64, nr int64 (32 bytes).
 *
 * A compressed file (zstd, Blender's default; gzip in old files) is
 * unpacked by the caller first. Pure: bytes in, pixels out, null when the
 * file holds no thumbnail or is not a .blend.
 */

export interface BlendThumbnail {
  readonly width: number;
  readonly height: number;
  /** RGBA, top row first (already flipped). */
  readonly rgba: Uint8Array;
}

interface Layout {
  readonly headerSize: number;
  readonly little: boolean;
  /** Reads one block head at `at`: code, data length, head size. */
  readonly head: (view: DataView, at: number) => { code: string; len: number; size: number } | null;
}

const ZSTD_MAGIC = [0x28, 0xb5, 0x2f, 0xfd];
const GZIP_MAGIC = [0x1f, 0x8b];

export type BlendCompression = 'none' | 'zstd' | 'gzip' | 'unknown';

/** How the file's bytes are packed, from its first bytes. */
export function blendCompression(bytes: Uint8Array): BlendCompression {
  const starts = (magic: readonly number[]): boolean => magic.every((b, i) => bytes[i] === b);
  if (starts(ZSTD_MAGIC)) {
    return 'zstd';
  }
  if (starts(GZIP_MAGIC)) {
    return 'gzip';
  }
  return ascii(bytes, 0, 7) === 'BLENDER' ? 'none' : 'unknown';
}

function ascii(bytes: Uint8Array, from: number, length: number): string {
  let out = '';
  for (let i = from; i < from + length && i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function layoutOf(bytes: Uint8Array): Layout | null {
  if (ascii(bytes, 0, 7) !== 'BLENDER') {
    return null;
  }
  // v1: "BLENDER17-01v0503"
  if (ascii(bytes, 7, 2) === '17' && bytes[9] === 0x2d && ascii(bytes, 10, 2) === '01') {
    const little = bytes[12] === 0x76;
    return {
      headerSize: 17,
      little,
      head: (view, at) => {
        if (at + 32 > view.byteLength) {
          return null;
        }
        const len = Number(view.getBigInt64(at + 16, little));
        return { code: ascii(new Uint8Array(view.buffer, view.byteOffset + at, 4), 0, 4), len, size: 32 };
      },
    };
  }
  const pointer = bytes[7] === 0x2d ? 8 : bytes[7] === 0x5f ? 4 : 0;
  if (pointer === 0) {
    return null;
  }
  const little = bytes[8] === 0x76;
  const size = 16 + pointer;
  return {
    headerSize: 12,
    little,
    head: (view, at) => {
      if (at + size > view.byteLength) {
        return null;
      }
      return { code: ascii(new Uint8Array(view.buffer, view.byteOffset + at, 4), 0, 4), len: view.getInt32(at + 4, little), size };
    },
  };
}

/** The thumbnail of uncompressed .blend bytes (the start of the file is enough), or null. */
export function readBlendThumbnail(bytes: Uint8Array): BlendThumbnail | null {
  const layout = layoutOf(bytes);
  if (layout === null) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = layout.headerSize;
  // The thumbnail comes right after the render and global blocks; give up well before the file's data.
  for (let guard = 0; guard < 64; guard++) {
    const head = layout.head(view, at);
    if (head === null || head.len < 0 || head.code === 'ENDB') {
      return null;
    }
    const data = at + head.size;
    if (head.code === 'TEST') {
      return thumbnailAt(bytes, view, data, head.len, layout.little);
    }
    if (head.code === 'DNA1' || head.code.startsWith('SC')) {
      return null; // past the place a thumbnail would be
    }
    at = data + head.len;
  }
  return null;
}

function thumbnailAt(bytes: Uint8Array, view: DataView, at: number, len: number, little: boolean): BlendThumbnail | null {
  if (at + 8 > bytes.length) {
    return null;
  }
  const width = view.getInt32(at, little);
  const height = view.getInt32(at + 4, little);
  const pixels = width * height * 4;
  if (width <= 0 || height <= 0 || width > 1024 || height > 1024 || pixels + 8 > len || at + 8 + pixels > bytes.length) {
    return null;
  }
  const rgba = new Uint8Array(pixels);
  const row = width * 4;
  for (let y = 0; y < height; y++) {
    const from = at + 8 + (height - 1 - y) * row;
    rgba.set(bytes.subarray(from, from + row), y * row);
  }
  return { width, height, rgba };
}
