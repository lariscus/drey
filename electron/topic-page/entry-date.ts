import type { TopicDateSource } from '../../shared/ipc-api';
import type { SearchableSection } from '../../shared/section-search';
import { formatDate } from '../../shared/timestamp';

export interface EntryDate {
  readonly day: string;
  readonly source: TopicDateSource;
  readonly time: string | null;
  /** The line of the heading that gave the time: what stands below it is one entry of the day, whatever headings it has. */
  readonly block: number;
}

/** What is known of the note as a whole. */
export interface NoteDate {
  /** The day a daily note is for. */
  readonly daily: string | null;
  readonly modifiedMs: number;
}

interface Frame {
  readonly level: number;
  readonly day: string | null;
  readonly time: string | null;
  readonly block: number;
}

const ISO = /(?<![\d-])(\d{4})-(\d{2})-(\d{2})(?![\d-])/;
const DOTTED = /(?<![\d.])(\d{1,2})\.(\d{1,2})\.(\d{4})(?!\d)/;
const TIME = /^(?:[01]?\d|2[0-3]):[0-5]\d(?!\d)/;
const UPDATED = /^updated:[ \t]*["']?(\d{4}-\d{2}-\d{2})(?!\d)/m;

/** The day a heading names, `2026-12-24` or `24.12.2026`; null without one, and for a day no calendar has. */
export function dayInHeading(heading: string): string | null {
  const iso = ISO.exec(heading);
  const dotted = iso === null ? DOTTED.exec(heading) : null;
  const parts = iso !== null ? [iso[1], iso[2], iso[3]] : dotted !== null ? [dotted[3], dotted[2], dotted[1]] : null;
  return parts === null ? null : realDay(parts.map(Number) as [number, number, number]);
}

/** The time a daily note's heading begins with, as `HH:mm`. */
export function timeOfHeading(heading: string): string | null {
  return TIME.exec(heading)?.[0].padStart(5, '0') ?? null;
}

/** The heading without what its day and time say already. */
export function headingWithoutDate(heading: string, source: TopicDateSource): string {
  const rest = source === 'daily' ? heading.replace(TIME, '') : source === 'heading' ? heading.replace(ISO, '').replace(DOTTED, '') : heading;
  return rest === heading ? heading : rest.replace(/^[\s,:;–—-]+|[\s,:;–—-]+$/g, '');
}

/**
 * The date of each section of a note, in its order. A daily note: its day, and the time of the heading above. Any other
 * note: the date in the heading or one above it, then `updated:` in the frontmatter, then the file's last change.
 */
export function sectionDates(sections: readonly SearchableSection[], note: NoteDate): EntryDate[] {
  const fallback = noteDay(sections[0], note);
  const above: Frame[] = [];
  return sections.map(({ heading, level = 0, line }) => {
    while (above.length > 0 && above[above.length - 1]!.level >= level) {
      above.pop();
    }
    const parent = above[above.length - 1] ?? { level: 0, day: null, time: null, block: line };
    const time = note.daily === null ? null : timeOfHeading(heading);
    const frame: Frame = {
      level,
      day: (note.daily === null && level > 0 ? dayInHeading(heading) : null) ?? parent.day,
      time: time ?? parent.time,
      block: time === null && parent.time !== null ? parent.block : line,
    };
    above.push(frame);
    const dated = frame.day === null ? fallback : { day: frame.day, source: 'heading' as const };
    return { ...dated, time: frame.time, block: frame.block };
  });
}

function noteDay(first: SearchableSection | undefined, { daily, modifiedMs }: NoteDate): { day: string; source: TopicDateSource } {
  if (daily !== null) {
    return { day: daily, source: 'daily' };
  }
  const updated = dayInHeading(UPDATED.exec(first?.frontmatter?.yaml ?? '')?.[1] ?? '');
  return updated !== null ? { day: updated, source: 'updated' } : { day: formatDate(new Date(modifiedMs)), source: 'file' };
}

function realDay([year, month, day]: readonly [number, number, number]): string | null {
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? formatDate(date) : null;
}
