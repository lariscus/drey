/**
 * What the Assistant's chat can be about (req-585, reshaped by req-697, concept D3): the chat no
 * longer follows the tab in focus, so a work is only what a chat note is bound to — a document
 * (`note:`), a thing of an ability (`about:`), or the day for a general chat. The pure half: no DOM, no API; `chat-place.ts` places
 * the panel, the base's conversation binds a new chat.
 */

/** One work: a note (its doc key and title), a thing of an ability (its key), or the day (its local date). */
export type PanelWork =
  | { readonly kind: 'note'; readonly key: string; readonly title: string }
  | { readonly kind: 'thing'; readonly key: string }
  | { readonly kind: 'day'; readonly day: string };

/** `concepts/Export concept.md` → `Export concept`. */
export function noteTitleOf(path: string): string {
  const name = path.split('/').pop() ?? path;
  return name.replace(/\.md$/iu, '');
}

/** The doc key of a document (`<vault>::<path>`): what a chat note's `note:` holds. */
export const docKeyOf = (vaultId: string | null, path: string): string => `${vaultId ?? ''}::${path}`;

/** The doc key's path (`<vault>::<path>` → `<path>`). */
export const pathOfDocKey = (key: string): string => {
  const at = key.indexOf('::');
  return at === -1 ? key : key.slice(at + 2);
};

/** Today's local date, `YYYY-MM-DD`. */
export function localToday(now: Date = new Date()): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
