/**
 * What main and the card say to each other about a report that becomes a note (`main/report-filing.ts`,
 * `renderer/report-card.ts`), and what makes an answer one that is worth a note.
 */
import type { FilingFolder, FilingPlace, FilingState } from '../../../shared/plugin-api';
import type { ChatNoteTurn, ReportAt } from './chat-note.js';

/** The report of a chat: the line that waits in it, or an answer saved as a note. */
export interface ReportRef {
  readonly chat: string;
  readonly at: ReportAt;
}

/** What the conversation read before the text was written; the card says it before the owner clicks. */
export interface ReportReads {
  readonly private: boolean;
  readonly foreign: readonly string[];
}

/** What the card shows; null: the report is settled, or the answer reads otherwise by now. */
export interface ReportLook extends ReportReads {
  readonly place: FilingPlace;
  readonly folders: readonly FilingFolder[];
  readonly why?: string;
}

export type ReportFiled =
  | { readonly kind: 'filed'; readonly place: FilingPlace; readonly added: boolean; /** The chat could not be told. */ readonly unrecorded?: true }
  /** Another place than the card said: a note stands there now, or none any more, or the folder is closed. */
  | { readonly kind: 'moved'; readonly state: FilingState }
  /** The conversation read more than the card said. */
  | { readonly kind: 'told'; readonly reads: ReportReads }
  /** He said no in the comparison that asks before a note is changed. */
  | { readonly kind: 'declined' }
  /** The note's tab holds typing he has not saved: nothing was added. */
  | { readonly kind: 'unsaved' }
  | { readonly kind: 'failed'; readonly error: string }
  | { readonly kind: 'gone' };

/** What the owner clicked: `add`: to the end of the note that is there. `told`: what the card said the conversation read. */
export interface ReportFileRequest extends ReportRef {
  readonly place: FilingPlace;
  readonly add: boolean;
  readonly told: ReportReads;
}

export const REPORT_IPC = { look: 'report:look', check: 'report:check', file: 'report:file', keep: 'report:keep' } as const;

/** From this length and this many headings on, *Save as note* stands under an answer. Both are estimates. */
export const LONG_ANSWER_CHARS = 3000;
export const LONG_ANSWER_HEADINGS = 3;

const HEADING = /^#{1,6}[ \t]+\S/gm;
const FENCED = /^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1[^\n]*$/gm;

/** The tools that make or change a note: an answer about such work is no text to file. */
const WRITES: ReadonlySet<string> = new Set(['vault_write', 'vault_edit', 'vault_propose', 'template_write', 'file_report']);

/** Whether the answer is long and ordered like a report, and its turn left no note. Counts only, reads no words. */
export function looksLikeReport({ text, tool }: Pick<ChatNoteTurn, 'text' | 'tool'>): boolean {
  if (text.length < LONG_ANSWER_CHARS || tool.some((entry) => entry.kind === 'edit' || entry.kind === 'written' || entry.kind === 'report' || (entry.kind === 'call' && WRITES.has(entry.name)))) {
    return false;
  }
  return (text.replace(FENCED, '').match(HEADING) ?? []).length >= LONG_ANSWER_HEADINGS;
}

const NAME_MAX = 80;

/** A file name from the text's first heading, else its first line; `fallback` where neither has a letter. */
export function reportName(text: string, fallback: string): string {
  const lines = text.split('\n').filter((line) => line.trim() !== '');
  const line = lines.find((one) => /^#{1,6}[ \t]+\S/.test(one)) ?? lines[0] ?? '';
  const words = line
    .replace(/^#{1,6}[ \t]+/, '')
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    // eslint-disable-next-line no-control-regex -- no file name holds them
    .replace(/[<>:"/\\|?*#^[\]`\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const cut = words.length <= NAME_MAX ? words : words.slice(0, NAME_MAX).replace(/\s+\S*$/, '');
  const name = cut.replace(/^\.+|[. ]+$/g, '');
  return /[\p{L}\p{N}]/u.test(name) ? name : fallback;
}

/** `Research/Models` of `Research/Models/a.md`, empty at the top level. */
export const folderOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')));

/** `a` of `Research/Models/a.md`. */
export const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '');

/** The path of a note `name` in `folder`; the ending is Drey's. */
export const pathIn = (folder: string, name: string): string => `${folder === '' ? '' : `${folder}/`}${name.trim().replace(/\.md$/i, '')}.md`;
