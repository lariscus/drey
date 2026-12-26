/** What to do while another program holds a file or a folder for a moment. */
import * as fsp from 'node:fs/promises';

/**
 * Waits between rename attempts. On Windows a virus scanner or a sync
 * client holding the target open for a moment fails the rename with one of
 * the codes below; it is gone a few milliseconds later.
 */
export const RENAME_RETRY_DELAYS_MS = [10, 40, 120];
const TRANSIENT_RENAME_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);

function errorCode(err: unknown): string | undefined {
  return (err as NodeJS.ErrnoException | null)?.code;
}

/**
 * Whether a rename failed because something holds the entry -- on Windows a
 * process with a handle inside a folder, or a file opened without sharing.
 * After {@link renameWithRetry} gave up this means "in use by another program".
 */
export function isEntryInUseError(err: unknown): boolean {
  return TRANSIENT_RENAME_CODES.has(errorCode(err) ?? '');
}

/**
 * `fsp.rename` with a short bounded retry on the transient codes above
 * (about 170 ms in all); any other error, or the last attempt's, is thrown.
 */
export function renameWithRetry(from: string, to: string): Promise<void> {
  return retryWhileHeld(() => fsp.rename(from, to));
}

/** Runs `op`, and again a few times while another program holds the file. */
export async function retryWhileHeld<T>(op: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await op();
    } catch (err) {
      const delay = RENAME_RETRY_DELAYS_MS[attempt];
      if (delay === undefined || !TRANSIENT_RENAME_CODES.has(errorCode(err) ?? '')) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}
