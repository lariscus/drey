/**
 * Pia's `memory.md` read as entries (req-542): one `- …` row each, in the persona memory's
 * line form (`- <date> · <ticket or —> · <persona>/<model> · <lesson>`, the owner's `- <date> · you · <lesson>`,
 * older rows as they were). What ageing needs of a row: its lesson, its date and whether the owner pinned it.
 * Pure; the engine owns the grammar (`specs/ticket-schema/personas.md`), this reads it without importing it.
 */

/** The pin mark a row may end with. */
const PIN = /[ \t]+\[pinned\][ \t]*$/;
const DATED = /^(\d{4}-\d{2}-\d{2}) · (.+)$/;
const OWNER = /^you · (.+)$/;
const PERSONA = /^(?:T-\d{4,}|—) · [a-z0-9][a-z0-9-]{0,63}\/\S+ · (.+)$/;

export interface MemoryEntry {
  /** The lesson alone, without date and evidence. */
  readonly lesson: string;
  /** The row's date (`YYYY-MM-DD`); null for an undated row. */
  readonly date: string | null;
  readonly pinned: boolean;
  /** The lesson compared loosely: what names the line in the companion's state. */
  readonly key: string;
}

/** A lesson as a key: whitespace, case and a trailing full stop do not make it another line. */
export function lessonKeyOf(lesson: string): string {
  return lesson
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.…]+$/, '')
    .toLowerCase();
}

/** One row's text (after the `- `) as its entry. */
export function entryOfRow(row: string): MemoryEntry {
  const pinned = PIN.test(row);
  const bare = row.replace(PIN, '').trim();
  const dated = DATED.exec(bare);
  const rest = dated === null ? bare : dated[2]!;
  const lesson = (OWNER.exec(rest)?.[1] ?? PERSONA.exec(rest)?.[1] ?? rest).trim();
  return { lesson, date: dated === null ? null : dated[1]!, pinned, key: lessonKeyOf(lesson) };
}

/** Every `- ` row of the file, in file order. */
export function memoryEntriesOf(text: string | null): readonly MemoryEntry[] {
  if (text === null) return [];
  return text
    .split(/\r?\n/)
    .filter((row) => row.startsWith('- '))
    .map((row) => entryOfRow(row.slice(2)));
}

/** The file's text without the rows whose key is in `keys`; every other line stays as it was. */
export function withoutEntries(text: string, keys: ReadonlySet<string>): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  return text
    .split(/\r?\n/)
    .filter((row) => !(row.startsWith('- ') && keys.has(entryOfRow(row.slice(2)).key)))
    .join(eol);
}
