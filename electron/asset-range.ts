import * as fs from 'node:fs';
import * as path from 'node:path';
import { Readable } from 'node:stream';

/** The bytes of a file a request asks for, both ends included. */
export interface ByteRange {
  readonly start: number;
  readonly end: number;
}

/** The types Chromium's player asks for by range; the system's own list differs from machine to machine. */
const MEDIA_TYPES: Readonly<Record<string, string>> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/mp4',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.ogv': 'video/ogg',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
};

/**
 * The one range a `Range` header names in a file of `size` bytes. `'none'`: the header is not one we serve (absent, several
 * ranges, another unit), so the whole file answers it, as HTTP allows. `'outside'`: it begins behind the end.
 */
export function rangeOf(header: string | null, size: number): ByteRange | 'none' | 'outside' {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? '');
  if (match === null || (match[1] === '' && match[2] === '')) {
    return 'none';
  }
  if (match[1] === '') {
    const last = Number(match[2]);
    return last === 0 || size === 0 ? 'outside' : { start: Math.max(0, size - last), end: size - 1 };
  }
  const start = Number(match[1]);
  const end = match[2] === '' ? size - 1 : Math.min(Number(match[2]), size - 1);
  if (match[2] !== '' && Number(match[2]) < start) {
    return 'none';
  }
  return start >= size ? 'outside' : { start, end };
}

/**
 * Answers a request for a part of a file, which is how a video is played before all of it is read and how it is sought in.
 * Null when the request names no range: the caller serves the whole file.
 */
export async function servePart(request: Request, filePath: string, origin: string): Promise<Response | null> {
  const header = request.headers.get('range');
  if (header === null) {
    return null;
  }
  const stat = await fs.promises.stat(filePath).catch(() => null);
  if (stat === null || !stat.isFile()) {
    return new Response('Not found', { status: 404 });
  }
  const range = rangeOf(header, stat.size);
  if (range === 'none') {
    return null;
  }
  const headers = new Headers({ 'Accept-Ranges': 'bytes', 'Access-Control-Allow-Origin': origin });
  if (range === 'outside') {
    headers.set('Content-Range', `bytes */${stat.size}`);
    return new Response(null, { status: 416, headers });
  }
  const type = MEDIA_TYPES[path.extname(filePath).toLowerCase()];
  if (type !== undefined) {
    headers.set('Content-Type', type);
  }
  headers.set('Content-Range', `bytes ${range.start}-${range.end}/${stat.size}`);
  headers.set('Content-Length', String(range.end - range.start + 1));
  return new Response(Readable.toWeb(fs.createReadStream(filePath, range)) as ReadableStream, { status: 206, headers });
}
