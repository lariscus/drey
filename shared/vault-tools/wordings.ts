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

/** The wordings with the places they stand for in `note`; the string is the refusal. */
export function placedWordings(note: string, wordings: readonly Wording[]): readonly MrsfWording[] | string {
  const placed: MrsfWording[] = [];
  for (const { label, oldText, newText } of wordings) {
    const at = findQuote(note, oldText);
    if (typeof at === 'string') {
      return `Error: the old_text of the wording "${oneLine(label, 40)}" ${at}. No comment was opened.`;
    }
    placed.push({ label, ...furtherOf(note, { ...at, proposed: newText, insertAfter: false }) });
  }
  return placed;
}
