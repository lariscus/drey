/**
 * A line of what Pia remembers about the owner, in `.drey/pia/memory.md`:
 *
 *     - 2026-11-09 · you · never touch the generated client
 *     - 2026-12-24 · — · you/conversation · Ralf reviews first
 *     - 2026-11-09 · T-0102 · ben/sonnet · run the repo's own test script
 *
 * The first he wrote himself, the second he said in a conversation, the third a persona of the crew kept. A line in
 * no form, written by hand, stays as it is. Crew reads and writes the same lines. Pure.
 */

export type OwnerLineAuthor =
  /** `said`: he told Pia in a conversation; absent = he wrote the line himself. */
  | { readonly kind: 'owner'; readonly said?: true }
  | { readonly kind: 'persona'; readonly persona: string; readonly model: string }
  | { readonly kind: 'unknown' };

export interface OwnerLine {
  readonly date: string | null;
  readonly ticket: string | null;
  readonly author: OwnerLineAuthor;
  /** The lesson itself — the line without its evidence. */
  readonly lesson: string;
}

/** At the end of a line marked *Always*. */
export const OWNER_PIN_MARKER = ' [pinned]';
/** A lesson is one line, bounded. */
export const OWNER_LINE_MAX = 300;

const OWNER = /^(\d{4}-\d{2}-\d{2}) · you · (.+)$/;
const PERSONA = /^(\d{4}-\d{2}-\d{2}) · (T-\d{4,}|—) · ([a-z0-9][a-z0-9-]{0,63})\/(\S+) · (.+)$/;
/** The author of a line the owner said in a conversation. */
const SAID = { persona: 'you', model: 'conversation' } as const;
const DATED = /^(\d{4}-\d{2}-\d{2}) · (?:(T-\d{4,}) · )?(.+)$/;

/** One entry's text (bullet and pin marker already stripped) read into its parts. */
export function parseOwnerLine(text: string): OwnerLine {
  const owner = OWNER.exec(text);
  if (owner !== null) {
    return { date: owner[1]!, ticket: null, author: { kind: 'owner' }, lesson: owner[2]!.trim() };
  }
  const persona = PERSONA.exec(text);
  if (persona !== null) {
    return {
      date: persona[1]!,
      ticket: persona[2] === '—' ? null : persona[2]!,
      author: persona[3] === SAID.persona && persona[4] === SAID.model ? { kind: 'owner', said: true } : { kind: 'persona', persona: persona[3]!, model: persona[4]! },
      lesson: persona[5]!.trim(),
    };
  }
  const dated = DATED.exec(text);
  if (dated !== null) {
    return { date: dated[1]!, ticket: dated[2] ?? null, author: { kind: 'unknown' }, lesson: dated[3]!.trim() };
  }
  return { date: null, ticket: null, author: { kind: 'unknown' }, lesson: text.trim() };
}

function flat(text: string): string {
  const one = text.replace(/\s+/g, ' ').trim();
  return one.length <= OWNER_LINE_MAX ? one : `${one.slice(0, OWNER_LINE_MAX - 1).trimEnd()}…`;
}

/** What the owner wrote on the Memory page, as its stored text (without the bullet). */
export const writtenOwnerText = (date: string, lesson: string): string => `${date} · you · ${flat(lesson)}`;

/** What the owner said to Pia himself, as its stored text (without the bullet). */
export function saidOwnerText(date: string, lesson: string): string {
  return `${date} · — · ${SAID.persona}/${SAID.model} · ${flat(lesson)}`;
}

/** What Pia put in her own words and the owner confirmed on the card. */
export const confirmedOwnerText = (date: string, lesson: string): string => `${date} · — · pia/assistant · ${flat(lesson)}`;

/** One memory entry: the line's text without bullet and pin marker, and whether it is pinned. */
export interface OwnerEntryText {
  readonly text: string;
  readonly pinned: boolean;
}

/** The memory file's entries in file order (oldest first): below a `#` header, no blanks. */
export function ownerEntriesOf(fileText: string): readonly OwnerEntryText[] {
  if (fileText.trim() === '') {
    return [];
  }
  const lines = fileText.replace(/\r\n/g, '\n').split('\n');
  const hasHeader = (lines[0] ?? '').startsWith('#');
  return (hasHeader ? lines.slice(1) : lines)
    .filter((line) => line.trim() !== '')
    .map((line) => {
      const pinned = line.trimEnd().endsWith(OWNER_PIN_MARKER);
      const bare = (pinned ? line.trimEnd().slice(0, -OWNER_PIN_MARKER.length) : line).trim();
      return { text: bare.startsWith('- ') ? bare.slice(2).trim() : bare, pinned };
    });
}
