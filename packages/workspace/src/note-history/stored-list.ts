/**
 * The JSON lists of the note history (a vault's index, a note's versions) as they are read back: only a missing file
 * is an empty list. One that cannot be read right now rejects, so nobody writes a shorter list over it; one whose
 * content is damaged is told apart, and a writer sets it aside before it writes a new one.
 */
import { promises as fsp } from 'node:fs';

export type StoredList<T> = { readonly kind: 'ok'; readonly value: T } | { readonly kind: 'missing' | 'damaged' };

/** The waits for a list another program holds or is writing in place (`safe-file.ts` waits as long). */
const RETRY_DELAYS_MS = [10, 40, 120];

const isMissing = (error: unknown): boolean => {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return code === 'ENOENT' || code === 'ENOTDIR';
};

async function readOnce<T>(file: string, usable: (value: unknown) => value is T): Promise<StoredList<T>> {
  const text = await fsp.readFile(file, 'utf-8');
  try {
    const value: unknown = JSON.parse(text);
    return usable(value) ? { kind: 'ok', value } : { kind: 'damaged' };
  } catch {
    return { kind: 'damaged' };
  }
}

/** The list in `file`; rejects when it is there and cannot be read. */
export async function readStoredList<T>(file: string, usable: (value: unknown) => value is T): Promise<StoredList<T>> {
  for (let attempt = 0; ; attempt++) {
    const delay = RETRY_DELAYS_MS[attempt];
    try {
      const list = await readOnce(file, usable);
      if (list.kind === 'ok' || delay === undefined) {
        return list;
      }
    } catch (error) {
      if (isMissing(error)) {
        return { kind: 'missing' };
      }
      if (delay === undefined) {
        throw error;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
}

/** Moves a damaged list to `<name>.damaged-<time>`; rejects when it cannot be moved, so it is never written over. */
export async function setListAside(file: string): Promise<void> {
  const aside = `${file}.damaged-${Date.now().toString(36)}`;
  console.warn(`[history] ${file} is damaged; kept as ${aside}`);
  await fsp.rename(file, aside);
}
