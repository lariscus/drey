/** What is asked of a PDF and what comes back, between those who read one (`electron/pdf-text/`) and those who tell a model of it. */

/** The part of a PDF that is wanted: whole pages from `from` on, until `chars` characters or `pages` pages are there. */
export interface PdfWindow {
  /** The first page, counted from 1. */
  readonly from: number;
  readonly pages: number;
  readonly chars: number;
  /** Of the first page the lines from this one on, counted from 1: where a page is longer than one answer. */
  readonly line?: number;
}

export interface PdfPage {
  readonly page: number;
  /** In reading order, an empty one between two paragraphs. None: the page holds no text. */
  readonly lines: readonly string[];
  /** The page is broken, where the others are not. */
  readonly damaged?: true;
}

/** Why nothing of a PDF can be read. `too-hard`: it took more time or memory than a file may. */
export type PdfFault = 'password' | 'damaged' | 'too-large' | 'too-hard' | 'failed';

export type PdfReading =
  | {
      readonly kind: 'pages';
      /** How many pages the file has. */
      readonly count: number;
      readonly title?: string;
      readonly read: readonly PdfPage[];
    }
  | { readonly kind: 'unreadable'; readonly fault: PdfFault };

/** Reads the text of a PDF. The bytes are hostile. Rejects only when `signal` ended it. */
export interface PdfReader {
  read(bytes: Uint8Array, window: PdfWindow, signal?: AbortSignal): Promise<PdfReading>;
}

/** The largest PDF that is opened. */
export const PDF_MAX_BYTES = 50 * 1024 * 1024;
/** The most pages one call reads. */
export const PDF_MAX_PAGES = 50;

export const isPdfPath = (path: string): boolean => /\.pdf$/i.test(path);
