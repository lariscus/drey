/** `vault_look` at a PDF: its pages drawn as pictures, a few at a time. Prompt text. */
import { isPdfPath } from '../pdf-text';
import { PICTURES_AT_ONCE, lookedLine, type MadePicture } from '../pictures';
import { ok, type McpToolResult } from './types';

const PAGES = `, one page or a few of a PDF (at most ${PICTURES_AT_ONCE} at once): a scan, or a page with a drawing. \`start_page\` and \`page_count\` choose them`;

/** The words of the tool's description about PDFs. */
export const PAGES_WORDS = PAGES;

export const PAGES_ARGUMENTS = {
  start_page: { type: 'integer', description: 'Only for a PDF: the first page to look at, 1-based. Default 1.' },
  page_count: { type: 'integer', description: `Only for a PDF: how many pages to look at, at most ${PICTURES_AT_ONCE}. Default 1. Ask for more only when the answer needs them.` },
} as const;

const whole = (raw: unknown, otherwise: number): number => (typeof raw === 'number' && Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : otherwise);

/** The pages a call asks for; null: the file is no PDF. */
export const pagesAsked = (path: string, args: Record<string, unknown>): { readonly from: number; readonly count: number } | null =>
  isPdfPath(path) ? { from: whole(args['start_page'], 1), count: Math.min(PICTURES_AT_ONCE, whole(args['page_count'], 1)) } : null;

const word = (from: number, to: number): string => (from === to ? `page ${from}` : `pages ${from} to ${to}`);

/** The part of the file the model did not see, which it has to say. */
function unseen(from: number, to: number, count: number): string {
  const parts = [...(from > 1 ? [word(1, from - 1)] : []), ...(to < count ? [word(to + 1, count)] : [])];
  return parts.length === 0 ? '' : ` This look does not show ${parts.join(' and ')}: name the pages you have not seen in your answer, and ask the user before you look at more than the next ${PICTURES_AT_ONCE}.`;
}

export function pagesShown(file: { readonly vaultId: string; readonly path: string }, from: number, made: { readonly count: number; readonly pictures: readonly MadePicture[]; /** Why the page after them is missing, as the end of a sentence. */ readonly stopped: string | null }): McpToolResult {
  const { count, pictures, stopped } = made;
  const to = from + pictures.length - 1;
  const line = lookedLine({ ...file, hashes: pictures.map(({ hash }) => hash), pages: { from, to, count } });
  const text = `${file.path}, ${word(from, to)} of ${count}: shown to you as ${pictures.length === 1 ? 'a picture' : 'pictures'} after the answers of this round, in this turn only. What you read off them can be wrong: say that you read it off a picture.${stopped === null ? '' : ` Page ${to + 1} could not be shown: ${stopped}.`}${unseen(from, to, count)}\n${line}`;
  return { ...ok(text), pictures: pictures.map(({ attachment }) => attachment) };
}
