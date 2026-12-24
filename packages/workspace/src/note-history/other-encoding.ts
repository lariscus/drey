/**
 * A file that is not UTF-8 (Windows-1252, UTF-16, an old export) is read with letters lost, so text made from that
 * reading must never replace it: the write is refused and the file keeps its bytes. There is no exception for a
 * forced write or a restored version, because the File history keeps text and could not hold what would be replaced.
 */
import { isUtf8 } from 'node:buffer';
import { promises as fsp } from 'node:fs';
import { OtherEncodingError } from './utf8-text';

export { isOtherEncoding, OtherEncodingError } from './utf8-text';

/** The waits of the atomic writes (`electron/safe-file.ts`, the engine's `atomic-note-write.ts`) and the codes they wait on. */
const HELD_RETRY_DELAYS_MS = [10, 40, 120];
const HELD_CODES: ReadonlySet<string | undefined> = new Set(['EPERM', 'EBUSY', 'EACCES']);

const BYTE_ORDER_MARK = '\ufeff';

/** The text of `bytes`; throws {@link OtherEncodingError} when they are not UTF-8. A byte order mark stays in the text. */
export function utf8TextOf(bytes: Buffer): string {
  if (!isUtf8(bytes)) {
    throw new OtherEncodingError();
  }
  return bytes.toString('utf8');
}

/** The file's bytes; one that another program holds for a moment (antivirus, a sync client) is read again before it fails. */
async function readHeld(file: string): Promise<Buffer> {
  for (const delay of HELD_RETRY_DELAYS_MS) {
    try {
      return await fsp.readFile(file);
    } catch (error) {
      if (!HELD_CODES.has((error as NodeJS.ErrnoException).code)) {
        throw error;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
  return fsp.readFile(file);
}

/** Rejects with {@link OtherEncodingError} when `file` exists and is not UTF-8: asked by a writer that does not read it itself. */
export async function assertUtf8File(file: string): Promise<void> {
  const bytes = await readHeld(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
      return null;
    }
    throw error;
  });
  if (bytes !== null) {
    utf8TextOf(bytes);
  }
}

/** `next` with the byte order mark of the text it replaces. */
export function keepByteOrderMark(replaced: string, next: string): string {
  return replaced.startsWith(BYTE_ORDER_MARK) && !next.startsWith(BYTE_ORDER_MARK) ? BYTE_ORDER_MARK + next : next;
}
