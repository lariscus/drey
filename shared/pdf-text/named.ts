/** The line a PDF stands as in a message: what it is, never its text. The model reads that with `vault_read`. Prompt text. */
import { faultWords, whyNoText, withoutText } from './answer';
import { isPdfPath, type PdfReading, type PdfWindow } from './types';

const BEGINNING = '[named only: PDF';

/** What is read to describe a PDF: its pages up to the first with text. */
export const FIRST_TEXT: PdfWindow = { from: 1, pages: 50, chars: 1 };

/** A PDF of an earlier message, which is not opened again only to describe it. */
export const PDF_NAMED = `${BEGINNING}]`;

/** Whether the text of the file at `path` in a message is such a line. A note may begin with the same words. */
export const isPdfLine = (path: string, text: string): boolean => isPdfPath(path) && text.startsWith(BEGINNING);

const sizeOf = (bytes: number): string => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

const WITHOUT_TEXT = ' no text Drey can read: ';

/** How many pages the PDF of such a line has when those that were read hold no text; null for any other. */
export function scannedPages(line: string): number | null {
  const found = line.startsWith(BEGINNING) && line.includes(WITHOUT_TEXT) ? /, (\d+) pages?[,.]/.exec(line) : null;
  return found === null ? null : Number(found[1]);
}

/** The line of a PDF whose first pages the message carries as pictures, for a model that cannot ask for others. */
export const scanShownLine = (count: number, shown: number): string =>
  `[PDF, ${count === 1 ? '1 page' : `${count} pages`} without text Drey can read: ${shown === 1 ? 'page 1 is' : `pages 1 to ${shown} are`} attached to this message as ${shown === 1 ? 'a picture' : 'pictures'}. Say that you read it off a picture.${shown < count ? ` The other pages you have not seen: say so.` : ''}]`;

/** The line of a PDF that goes with the message as the file it is. */
export const PDF_ATTACHED = '[PDF, attached to this message as a file]';

/** `bytes`: the size of the file, null where it is not known. */
export function pdfLine(bytes: number | null, reading: PdfReading): string {
  const size = bytes !== null ? `, ${sizeOf(bytes)}` : '';
  if (reading.kind === 'unreadable') {
    return `${BEGINNING}${size}. It ${faultWords(reading.fault)}]`;
  }
  const pages = reading.count === 1 ? '1 page' : `${reading.count} pages`;
  const all = reading.kind === 'pages' && reading.read.length === reading.count;
  const none = withoutText(reading) ? `${all ? '. It has' : `. Its first ${reading.read.length} pages have`}${WITHOUT_TEXT}${whyNoText(reading)}` : '';
  return `${BEGINNING}${size}, ${pages}${reading.title === undefined ? '' : `, title "${reading.title}"`}${none}]`;
}
