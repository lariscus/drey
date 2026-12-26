/** The line a PDF stands as in a message: what it is, never its text. The model reads that with `vault_read`. Prompt text. */
import { faultWords, withoutText } from './answer';
import { PDF_MAX_BYTES, type PdfReading, type PdfWindow } from './types';

const BEGINNING = '[named only: PDF';

/** What is read to describe a PDF: its pages up to the first with text. */
export const FIRST_TEXT: PdfWindow = { from: 1, pages: 50, chars: 1 };

/** A PDF of an earlier message, which is not opened again only to describe it. */
export const PDF_NAMED = `${BEGINNING}]`;

/** Whether a file's text in a message is such a line. */
export const isPdfLine = (text: string): boolean => text.startsWith(BEGINNING);

const sizeOf = (bytes: number): string => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** `bytes`: the size of the file, null for one above {@link PDF_MAX_BYTES}. */
export function pdfLine(bytes: number | null, reading: PdfReading): string {
  const size = bytes === null ? `more than ${PDF_MAX_BYTES / 1024 / 1024} MB` : sizeOf(bytes);
  if (reading.kind === 'unreadable') {
    return `${BEGINNING}, ${size}. It ${faultWords(reading.fault)}]`;
  }
  const pages = reading.count === 1 ? '1 page' : `${reading.count} pages`;
  const none = withoutText(reading) && reading.read.length === reading.count ? '. It has no text, only pictures (a scan), and pictures of a PDF are not read' : '';
  return `${BEGINNING}, ${size}, ${pages}${reading.title === undefined ? '' : `, title "${reading.title}"`}${none}]`;
}
