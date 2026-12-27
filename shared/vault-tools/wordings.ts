import { furtherOf, type MrsfWording } from '../review';
import { findQuote, oneLine } from './quote';

const MAX_WORDINGS = 4;

interface Wording {
  readonly label: string;
  readonly oldText: string;
  readonly newText: string;
}

/** The `wordings` of a `vault_comment_add` call; the string is the refusal the model reads. */
export function parseWordings(raw: unknown): readonly Wording[] | string {
  if (raw === undefined || raw === null) {
    return [];
  }
  const text = (value: unknown): string => (typeof value === 'string' ? value.replace(/\r\n/g, '\n') : '');
  const wordings = (Array.isArray(raw) ? raw : []).map((one: Record<string, unknown> | null) => ({ label: text(one?.['label']).trim(), oldText: text(one?.['old_text']), newText: text(one?.['new_text']) }));
  if (!Array.isArray(raw) || wordings.some(({ label, oldText }) => label === '' || oldText.trim() === '')) {
    return 'Error: `wordings` is a list of {"label": "…", "old_text": "…", "new_text": "…"}; `label` and `old_text` may not be empty. No comment was opened.';
  }
  return wordings.length > MAX_WORDINGS ? `Error: at most ${MAX_WORDINGS} wordings stand under one question. No comment was opened.` : wordings;
}

/**
 * The passage with the blanks the model quoted around it, for `newText` was written for them too: a row's line break, an
 * item's indent. Where the note has other blanks there, the new text loses its own. What both have goes from both.
 */
function wholePassage(note: string, at: { readonly from: number; readonly to: number }, oldText: string, newText: string): { from: number; to: number; proposed: string } {
  const [lead, tail] = [/^\s*/.exec(oldText)![0], /\s*$/.exec(oldText)![0]];
  const [leads, tails] = [note.endsWith(lead, at.from), note.startsWith(tail, at.to)];
  let from = leads ? at.from - lead.length : at.from;
  let to = tails ? at.to + tail.length : at.to;
  let proposed = leads ? newText : newText.trimStart();
  proposed = tails ? proposed : proposed.trimEnd();
  // A break the old text ends with and the new one lacks was forgotten: only taking all away takes the line too.
  if (tails && proposed.trim() !== '' && !/\s$/.test(proposed)) {
    to = at.to;
  }
  while (from < to && proposed !== '' && /\s/.test(proposed[0]!) && proposed[0] === note[from]) {
    from++;
    proposed = proposed.slice(1);
  }
  while (to > from && proposed !== '' && /\s/.test(proposed.at(-1)!) && proposed.at(-1) === note[to - 1]) {
    to--;
    proposed = proposed.slice(0, -1);
  }
  return { from, to, proposed };
}

/** The wordings with the places they stand for in `note`; the string is the refusal. */
export function placedWordings(note: string, wordings: readonly Wording[]): readonly MrsfWording[] | string {
  const placed: MrsfWording[] = [];
  for (const { label, oldText, newText } of wordings) {
    const at = findQuote(note, oldText);
    if (typeof at === 'string') {
      return `Error: the old_text of the wording "${oneLine(label, 40)}" ${at}. No comment was opened.`;
    }
    placed.push({ label, ...furtherOf(note, { ...wholePassage(note, at, oldText, newText), insertAfter: false }) });
  }
  return placed;
}
