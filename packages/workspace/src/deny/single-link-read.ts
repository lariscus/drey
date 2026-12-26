/**
 * D-337: reading a file for a model, a crew run or a device only when it has one name on disk
 * (`linked-file.ts`). The count is taken from the handle the text is then read through (`fstat`), not from a second
 * lookup of the path, so a name swapped for a link between the check and the read is still caught. A folder on
 * the way that becomes a link meanwhile is caught by `readInPlace`: every reader here drops such a text.
 */
import { open } from 'node:fs/promises';
import { hasOtherNames, LinkedFileRefusal } from './linked-file';
import { readInPlace } from './real-place';

/** A file's text and its modification time (ms), read through one handle. */
export interface SingleLinkText {
  readonly text: string;
  readonly mtimeMs: number;
}

/** The whole file as UTF-8 text; rejects with {@link LinkedFileRefusal} when it has more than one name. */
export function readSingleLinkText(absolute: string): Promise<SingleLinkText> {
  return readInPlace(absolute, () => textThrough(absolute));
}

async function textThrough(absolute: string): Promise<SingleLinkText> {
  const handle = await open(absolute, 'r');
  try {
    const stat = await handle.stat();
    if (hasOtherNames(stat)) {
      throw new LinkedFileRefusal();
    }
    return { text: await handle.readFile({ encoding: 'utf8' }), mtimeMs: stat.mtimeMs };
  } finally {
    await handle.close();
  }
}

/** The whole file as bytes, null when it has more than `maxBytes`; rejects with {@link LinkedFileRefusal} when it has more than one name. */
export function readSingleLinkBytes(absolute: string, maxBytes: number): Promise<Uint8Array | null> {
  return readInPlace(absolute, () => bytesThrough(absolute, maxBytes));
}

async function bytesThrough(absolute: string, maxBytes: number): Promise<Uint8Array | null> {
  const handle = await open(absolute, 'r');
  try {
    const stat = await handle.stat();
    if (hasOtherNames(stat)) {
      throw new LinkedFileRefusal();
    }
    return stat.size > maxBytes ? null : await handle.readFile();
  } finally {
    await handle.close();
  }
}

/** At most `maxBytes` from the file's start; rejects with {@link LinkedFileRefusal} when it has more than one name. */
export function readSingleLinkHead(absolute: string, maxBytes: number): Promise<Uint8Array> {
  return readInPlace(absolute, () => headThrough(absolute, maxBytes));
}

async function headThrough(absolute: string, maxBytes: number): Promise<Uint8Array> {
  const handle = await open(absolute, 'r');
  try {
    if (hasOtherNames(await handle.stat())) {
      throw new LinkedFileRefusal();
    }
    const buffer = Buffer.alloc(maxBytes);
    const { bytesRead } = await handle.read(buffer, 0, maxBytes, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}
