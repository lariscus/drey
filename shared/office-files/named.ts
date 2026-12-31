/** The line a Word or Excel file stands as in a message: what it is, never its text. The model reads that with `vault_read`. Prompt text. */
import { isSignalAborted } from '../abort';
import { sizeWords } from '../file-size';
import { officeFaultWords, sheetNames } from './answer';
import { isExcelPath, type OfficeReader, type OfficeReading } from './types';

const BEGINNING = '[named only: ';
const kindOf = (path: string): string => (isExcelPath(path) ? 'Excel workbook' : 'Word document');

/** One of an earlier message, which is not opened again only to describe it. */
export const officeNamed = (path: string): string => `${BEGINNING}${kindOf(path)}]`;

/** Whether `text` is such a line for the file at `path`. */
export const isOfficeLine = (path: string, text: string): boolean => text.startsWith(officeNamed(path).slice(0, -1));

const counted = (count: number, word: string): string => (count === 0 ? '' : `, ${count} ${word}${count === 1 ? '' : 's'}`);

function about(reading: OfficeReading): string {
  switch (reading.kind) {
    case 'unreadable':
      return `. It ${officeFaultWords(reading.fault)}`;
    case 'word':
      return `${reading.title === undefined ? '' : `, title "${reading.title}"`}${counted(reading.text.split(/\s+/).filter(Boolean).length, 'word').replace(', ', ', about ')}${counted(reading.comments, 'comment')}${counted(reading.changes, 'tracked change')}`;
    case 'sheets':
      return `, ${reading.sheets.length === 1 ? 'sheet' : 'sheets'} ${sheetNames(reading.sheets)}`;
  }
}

/** The user waits for this line before his message goes out; the model itself may take longer. */
const DESCRIBE_MS = 10_000;

/** `load`: the file's bytes, null for a file that is too large. Rejects when `signal` ended it, or the file could not be loaded. */
export async function attachedOfficeLine(reader: OfficeReader, file: { readonly path: string; load(): Promise<Uint8Array | null> }, signal?: AbortSignal, ms = DESCRIBE_MS): Promise<string> {
  let size: number | null = null;
  const loaded = async (): Promise<Uint8Array | null> => {
    const bytes = await file.load();
    size = bytes?.byteLength ?? null;
    return bytes;
  };
  const clock = AbortSignal.timeout(ms);
  const reading = await reader.read(loaded, { chars: 1 }, signal === undefined ? clock : AbortSignal.any([signal, clock])).catch((error: unknown): OfficeReading => {
    if (clock.aborted && !isSignalAborted(signal)) {
      return { kind: 'unreadable', fault: 'too-hard' };
    }
    throw error;
  });
  return `${BEGINNING}${kindOf(file.path)}${size === null ? '' : `, ${sizeWords(size)}`}${about(reading)}]`;
}
