/**
 * A PDF as a model reads it: `[page 3]` before the text of each page, and a last line that says which pages these are
 * and how to go on. A page is kept whole unless it alone is longer than one answer. Prompt text.
 */
import { PDF_MAX_BYTES, PDF_MAX_PAGES, type PdfFault, type PdfPage, type PdfReading, type PdfWindow } from './types';

/** How the tool that answers calls its two arguments. */
export interface PdfArguments {
  readonly page: string;
  readonly line: string;
}

const FAULTS: Readonly<Record<PdfFault, string>> = {
  password: 'is protected with a password, so its text cannot be read',
  damaged: 'is damaged or no PDF, so it cannot be read',
  'too-large': `is larger than ${PDF_MAX_BYTES / 1024 / 1024} MB and is not opened`,
  'too-hard': 'took too much time or memory to read, so the reading was ended. Fewer pages at a time may work',
  failed: 'could not be read: the program that reads PDFs did not answer',
};

const NO_TEXT = 'Its pages are pictures (a scan) or empty, and only the text of a PDF is read, never its pictures. Say so in your answer; do not guess what it says.';

/** Why nothing of the PDF was read, as the end of a sentence that begins with its name. */
export const faultWords = (fault: PdfFault): string => FAULTS[fault];

/** Whether pages were read and none of them holds text. */
export const withoutText = (reading: Extract<PdfReading, { kind: 'pages' }>): boolean =>
  reading.read.length > 0 && reading.read.every((page) => page.lines.length === 0 && page.damaged !== true);

const whole = (raw: unknown, otherwise: number): number => (typeof raw === 'number' && Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : otherwise);

/** The window a call asks for. */
export function pdfWindow(asked: { readonly page?: unknown; readonly pages?: unknown; readonly line?: unknown }, chars: number): PdfWindow {
  const line = whole(asked.line, 1);
  return { from: whole(asked.page, 1), pages: Math.min(PDF_MAX_PAGES, whole(asked.pages, PDF_MAX_PAGES)), chars, ...(line > 1 ? { line } : {}) };
}

const pagesWord = (from: number, to: number): string => (from === to ? `page ${from}` : `pages ${from} to ${to}`);

interface Shown {
  readonly parts: string[];
  readonly last: number;
  /** The line the last page goes on with, where it was cut. */
  readonly next: number | null;
}

/** What a page stands as; `room` cuts only the first page of an answer. */
function shownPages(read: readonly PdfPage[], window: PdfWindow): Shown {
  const parts: string[] = [];
  let room = window.chars;
  let last = window.from;
  for (const [index, { page, lines, damaged }] of read.entries()) {
    const start = index === 0 ? (window.line ?? 1) : 1;
    if (lines.length === 0) {
      parts.push(damaged === true ? `[page ${page}: it is damaged and could not be read]` : `[page ${page}: no text, only pictures or nothing]`);
      last = page;
      continue;
    }
    const wanted = lines.slice(start - 1);
    const size = wanted.reduce((sum, line) => sum + line.length + 1, 0);
    if (size > room && index > 0) {
      break;
    }
    const kept: string[] = [];
    for (const line of wanted) {
      if (kept.length > 0 && line.length + 1 > room) {
        break;
      }
      kept.push(line);
      room -= line.length + 1;
    }
    parts.push(`[page ${page}${start > 1 ? `, from line ${start}` : ''}]\n${kept.join('\n')}`);
    last = page;
    if (kept.length < wanted.length) {
      return { parts, last, next: start + kept.length };
    }
  }
  return { parts, last, next: null };
}

/** The answer about `name`; `error`: nothing was read, and why. */
export function pdfAnswer(name: string, reading: PdfReading, window: PdfWindow, by: PdfArguments): { readonly text: string; readonly error?: true } {
  if (reading.kind === 'unreadable') {
    return { text: `Error: ${name} ${faultWords(reading.fault)}.`, error: true };
  }
  const { count, read, title } = reading;
  if (window.from > count) {
    return { text: `Error: ${name} has only ${count === 1 ? '1 page' : `${count} pages`}, so ${by.page} ${window.from} is past its end.`, error: true };
  }
  const first = read[0];
  if (window.line !== undefined && first !== undefined && window.line > Math.max(1, first.lines.length)) {
    return { text: `Error: page ${window.from} of ${name} has only ${first.lines.length} lines, so ${by.line} ${window.line} is past its end.`, error: true };
  }
  if (withoutText(reading) && read.length === count) {
    return { text: `Error: ${name} (${count === 1 ? '1 page' : `${count} pages`}) has no text. ${NO_TEXT}`, error: true };
  }
  const { parts, last, next } = shownPages(read, window);
  const more = next !== null ? ` Page ${last} goes on: continue with ${by.page}=${last} and ${by.line}=${next}.` : last < count ? ` Continue with ${by.page}=${last + 1}.` : '';
  const none = withoutText(reading) ? ` None of these pages has text. ${NO_TEXT}` : '';
  return { text: `${parts.join('\n\n')}\n[${name}${title === undefined ? '' : `, "${title}"`}: ${pagesWord(window.from, last)} of ${count}.${more}${none}]` };
}

/** The pages an answer of {@link pdfAnswer} shows, from its last line, also where it stands in a block of foreign text; null for any other text. */
export function pagesShown(answer: string): { readonly from: number; readonly to: number } | null {
  const found = /^\[page \d/m.test(answer) ? [...answer.matchAll(/^\[.*: pages? (\d+)(?: to (\d+))? of \d+\..*\]$/gm)].at(-1) : undefined;
  return found === undefined ? null : { from: Number(found[1]), to: Number(found[2] ?? found[1]) };
}
