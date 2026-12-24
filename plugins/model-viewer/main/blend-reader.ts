/**
 * Reads the start of a .blend, unpacking it when Blender saved it
 * compressed (zstd since 3.0, gzip before), and returns its thumbnail
 * (req-637). The thumbnail sits in the first blocks, so at most a few
 * megabytes are read and unpacked, never the whole file.
 */
import { open } from 'node:fs/promises';
import type { Transform } from 'node:stream';
import { createGunzip } from 'node:zlib';
import * as zlib from 'node:zlib';
import { blendCompression, readBlendThumbnail, type BlendThumbnail } from '../shared/blend-thumbnail';

const READ_LIMIT = 8 * 1024 * 1024;
const UNPACKED_LIMIT = 4 * 1024 * 1024;

async function readStart(file: string): Promise<Uint8Array> {
  const handle = await open(file, 'r');
  try {
    const buffer = Buffer.alloc(READ_LIMIT);
    const { bytesRead } = await handle.read(buffer, 0, READ_LIMIT, 0);
    return new Uint8Array(buffer.buffer, buffer.byteOffset, bytesRead);
  } finally {
    await handle.close();
  }
}

type Inflater = Transform;

/** The zstd stream where this Node has one (Node 22.15+); null otherwise. */
function zstdStream(): Inflater | null {
  const create = (zlib as unknown as { createZstdDecompress?: () => Inflater }).createZstdDecompress;
  return typeof create === 'function' ? create() : null;
}

/** Unpacks up to UNPACKED_LIMIT bytes; a truncated input (we read only the start) is expected and fine. */
function unpackStart(stream: Inflater, packed: Uint8Array): Promise<Uint8Array> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let done = false;
    const finish = (): void => {
      if (!done) {
        done = true;
        resolve(new Uint8Array(Buffer.concat(chunks)));
      }
    };
    stream.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
      total += chunk.length;
      if (total >= UNPACKED_LIMIT) {
        finish();
        stream.destroy();
      }
    });
    stream.on('end', finish);
    stream.on('close', finish);
    stream.on('error', finish);
    stream.end(Buffer.from(packed));
  });
}

export async function blendThumbnail(file: string): Promise<BlendThumbnail | null> {
  const start = await readStart(file);
  switch (blendCompression(start)) {
    case 'none':
      return readBlendThumbnail(start);
    case 'gzip':
      return readBlendThumbnail(await unpackStart(createGunzip(), start));
    case 'zstd': {
      const stream = zstdStream();
      return stream === null ? null : readBlendThumbnail(await unpackStart(stream, start));
    }
    case 'unknown':
      return null;
  }
}
