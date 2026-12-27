/**
 * draw.io's packed page: the XML URL-encoded, deflated without a header, in base64. Unpacked in small pieces with a limit, because a few
 * kilobytes can unpack to gigabytes. Runs in both processes.
 */
import { DrawingError } from './drawing-error';

/** The longest page Drey unpacks, in bytes. */
export const MAX_PAGE_BYTES = 20_000_000;
/** Deflate makes at most about a thousand bytes of one, so a piece stays below four megabytes. */
const PIECE = 4096;

function bytesOf(base64: string): Uint8Array<ArrayBuffer> {
  try {
    return Uint8Array.from(atob(base64), (sign) => sign.charCodeAt(0));
  } catch {
    throw new DrawingError('damaged');
  }
}

function inPieces(bytes: Uint8Array<ArrayBuffer>): ReadableStream<Uint8Array<ArrayBuffer>> {
  let at = 0;
  return new ReadableStream({
    pull(controller): void {
      if (at >= bytes.length) {
        controller.close();
        return;
      }
      controller.enqueue(bytes.slice(at, at + PIECE));
      at += PIECE;
    },
  });
}

async function collect(stream: ReadableStream<Uint8Array>, limit: number): Promise<Uint8Array> {
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    size += value.length;
    if (size > limit) {
      void reader.cancel().catch(() => undefined);
      throw new DrawingError('too-large');
    }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

export async function unpackPage(packed: string, limit = MAX_PAGE_BYTES): Promise<string> {
  const bytes = bytesOf(packed.replace(/\s+/g, ''));
  try {
    const unpacked = await collect(inPieces(bytes).pipeThrough(new DecompressionStream('deflate-raw')), limit);
    return decodeURIComponent(new TextDecoder().decode(unpacked));
  } catch (error) {
    throw error instanceof DrawingError ? error : new DrawingError('damaged');
  }
}

export async function packPage(xml: string): Promise<string> {
  const bytes = new TextEncoder().encode(encodeURIComponent(xml));
  const packed = await collect(inPieces(bytes).pipeThrough(new CompressionStream('deflate-raw')), Number.POSITIVE_INFINITY);
  let binary = '';
  for (let at = 0; at < packed.length; at += 8192) {
    binary += String.fromCharCode(...packed.subarray(at, at + 8192));
  }
  return btoa(binary);
}
