/**
 * `memory.md` as a list of lines that can be changed one at a time. A line is what stands in the file without its
 * bullet, the mark *Always* included, so a line that is moved out and back is the same line. Pure: every change
 * answers a new value, and null where the line meant is not there any more.
 */
import { OWNER_PIN_MARKER, ownerEntriesOf, parseOwnerLine, type OwnerEntryText } from './owner-line';

/** The memory holds this many lines; past it the oldest line not marked *Always* leaves. */
export const OWNER_MEMORY_CAP = 200;

const HEADER = '# Memory';

/** An entry, and whether its line opened with a bullet: a line written by hand without one keeps its form. */
interface Row extends OwnerEntryText {
  readonly bare?: true;
}

const lineOf = (entry: OwnerEntryText): string => `${entry.text}${entry.pinned ? OWNER_PIN_MARKER : ''}`;

export interface OwnerLineRef {
  readonly index: number;
  /** The entry's text as the caller saw it. */
  readonly text: string;
}

export class OwnerText {
  private constructor(
    private readonly header: string,
    readonly entries: readonly Row[],
  ) {}

  static of(text: string | null): OwnerText {
    const all = (text ?? '').split(/\r?\n/);
    const headed = all[0]!.startsWith('#');
    const raw = (headed ? all.slice(1) : all).filter((line) => line.trim() !== '');
    const rows = ownerEntriesOf(text ?? '').map((entry, i): Row => (raw[i]!.trimStart().startsWith('- ') ? entry : { ...entry, bare: true }));
    return new OwnerText(headed ? all[0]! : HEADER, rows);
  }

  get lines(): readonly string[] {
    return this.entries.map(lineOf);
  }

  toString(): string {
    return `${[this.header, '', ...this.entries.map((row) => `${row.bare === true ? '' : '- '}${lineOf(row)}`)].join('\n')}\n`;
  }

  /** Whether a lesson stands in the memory already, whatever its date and source. */
  holds(lesson: string): boolean {
    const wanted = keyOf(lesson);
    return this.entries.some((entry) => keyOf(parseOwnerLine(entry.text).lesson) === wanted);
  }

  /** The line put in by its date, after every line of the same day; one without a date goes last. */
  with(line: string): OwnerText {
    const [entry] = ownerEntriesOf(`${HEADER}\n- ${line}`);
    if (entry === undefined) {
      return this;
    }
    const date = parseOwnerLine(entry.text).date;
    const later = date === null ? -1 : this.entries.findIndex((other) => (parseOwnerLine(other.text).date ?? '') > date);
    const at = later < 0 ? this.entries.length : later;
    return this.over([...this.entries.slice(0, at), entry, ...this.entries.slice(at)]);
  }

  without(ref: OwnerLineRef): OwnerText | null {
    return this.at(ref) === null ? null : this.over(this.entries.filter((_, i) => i !== ref.index));
  }

  replaced(ref: OwnerLineRef, text: string): OwnerText | null {
    const old = this.at(ref);
    return old === null ? null : this.over(this.entries.map((entry, i) => (i === ref.index ? { ...old, text } : entry)));
  }

  /** `ref` is a line of this very value. */
  pinned(ref: OwnerLineRef, pinned: boolean): OwnerText {
    return this.over(this.entries.map((entry, i) => (i === ref.index ? { ...entry, pinned } : entry)));
  }

  /** Within {@link OWNER_MEMORY_CAP}: the oldest lines leave, never one marked *Always*. */
  capped(): OwnerText {
    let over = this.entries.length - OWNER_MEMORY_CAP;
    return over <= 0 ? this : this.over(this.entries.filter((entry) => entry.pinned || over-- <= 0));
  }

  /** The lines of `before` that are not here any more; a line that stood twice counts twice. */
  lostFrom(before: OwnerText): readonly string[] {
    const left = this.entries.map((entry) => entry.text);
    const lost = before.entries.filter((entry) => {
      const at = left.indexOf(entry.text);
      if (at >= 0) {
        left.splice(at, 1);
      }
      return at < 0;
    });
    return lost.map(lineOf);
  }

  private at(ref: OwnerLineRef): Row | null {
    const entry = this.entries[ref.index];
    return entry?.text === ref.text ? entry : null;
  }

  private over(entries: readonly Row[]): OwnerText {
    return new OwnerText(this.header, entries);
  }
}

const keyOf = (lesson: string): string => lesson.replace(/\s+/g, ' ').trim().replace(/[.…]+$/, '').toLowerCase();
