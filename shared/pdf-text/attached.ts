/** The line of an attached PDF, which the user waits for before his message goes out. */
import { isSignalAborted } from '../abort';
import { FIRST_TEXT, pdfLine } from './named';
import type { PdfReader, PdfReading } from './types';

/** All of it, a place in the line of files included; the model itself may take longer when it reads the pages. */
const DESCRIBE_MS = 10_000;

/** `load`: the file's bytes, null for a file that is too large. Rejects when `signal` ended it, or the file could not be loaded. */
export async function attachedPdfLine(reader: PdfReader, load: () => Promise<Uint8Array | null>, signal?: AbortSignal, ms = DESCRIBE_MS): Promise<string> {
  let size: number | null = null;
  const loaded = async (): Promise<Uint8Array | null> => {
    const bytes = await load();
    size = bytes?.byteLength ?? null;
    return bytes;
  };
  const clock = AbortSignal.timeout(ms);
  const reading = await reader.read(loaded, FIRST_TEXT, signal === undefined ? clock : AbortSignal.any([signal, clock])).catch((error: unknown): PdfReading => {
    if (clock.aborted && !isSignalAborted(signal)) {
      return { kind: 'unreadable', fault: 'too-hard' };
    }
    throw error;
  });
  return pdfLine(size, reading);
}
