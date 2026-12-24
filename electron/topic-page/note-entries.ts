import { createHash } from 'node:crypto';
import type { TopicEntry } from '../../shared/ipc-api';
import type { SdkTaskRecord } from '../../shared/plugin-api';
import type { SearchableSection, SectionMatcher } from '../../shared/section-search';
import { NOTE_FILE } from '../../shared/wikilinks';
import { headingWithoutDate, sectionDates, type EntryDate, type NoteDate } from './entry-date';
import { entryText } from './entry-text';

/** One note as the index or its unsaved tab has it. */
export interface TopicNote extends NoteDate {
  readonly vaultId: string;
  readonly path: string;
  readonly sections: readonly SearchableSection[];
}

export interface DatedEntry extends TopicEntry {
  readonly block: number;
}

export const noteKey = ({ vaultId, path }: { readonly vaultId: string; readonly path: string }): string => `${vaultId}::${path}`;

/** The entries of one note: its sections with the topic. One that only held tasks shown above is none. */
export function entriesOf(note: TopicNote, topic: string, matcher: SectionMatcher, tasks: readonly SdkTaskRecord[]): DatedEntry[] {
  const { sections } = note;
  if (!sections.some((section) => matcher.matches(section))) {
    return [];
  }
  const bodyLine = (sections[0]?.frontmatter?.lines ?? 0) + 1;
  const dates = sectionDates(sections, note);
  return sections.flatMap((section, i) => {
    if (!matcher.matches(section)) {
      return [];
    }
    const { text, tasksMoved } = entryText(section, bodyLine, topic, tasks);
    return text === '' && tasksMoved ? [] : [entry(note, section, dates[i]!, topic, text)];
  });
}

function entry({ vaultId, path }: TopicNote, section: SearchableSection, date: EntryDate, topic: string, text: string): DatedEntry {
  const name = path.slice(path.lastIndexOf('/') + 1).replace(NOTE_FILE, '');
  const own = section.namedByFile === true ? '' : headingWithoutDate(withoutTopic(section.heading, topic), date.source);
  return {
    id: `${vaultId}::${path}::${section.line}`,
    vaultId,
    path,
    line: section.line,
    day: date.day,
    source: date.source,
    time: date.time,
    note: date.source === 'daily' ? null : name,
    heading: own.toLowerCase() === name.toLowerCase() ? '' : own,
    text,
    block: date.block,
  };
}

function withoutTopic(heading: string, topic: string): string {
  return heading.split(/(\s+)/).filter((word) => word.toLowerCase() !== `#${topic}`).join('').replace(/\s{2,}/g, ' ').trim();
}

/** Newest day first. In a day the latest entry of the daily note first, its own headings in order; then the other notes. */
export function byDate(a: DatedEntry, b: DatedEntry): number {
  return (
    b.day.localeCompare(a.day) ||
    Number(b.source === 'daily') - Number(a.source === 'daily') ||
    a.path.localeCompare(b.path) ||
    (a.source === 'daily' ? b.block - a.block : 0) ||
    a.line - b.line
  );
}

const TASK_STATE = /^([ \t]*(?:[-*+]|\d+[.)])[ \t]+)\[[ xX]\]/;
const DONE_DATE = /[ \t]*✅[ \t]*\d{4}-\d{2}-\d{2}/gu;
const DONE_MARKER = /#task\/done(?![\p{L}\p{N}_/-])/gu;

/** What the note says on the topic, in one short mark. Ticking a task is not another text: its place is above the entries. */
export function markOf({ sections }: TopicNote, matcher: SectionMatcher): string {
  const said = sections.filter((section) => matcher.matches(section)).map(({ heading, text }) => `${heading}\n${text}`);
  const plain = said.join('\n\0').split('\n').map((line) => line.replace(TASK_STATE, '$1[ ]').replace(DONE_DATE, '').replace(DONE_MARKER, '#task'));
  return createHash('sha1').update(plain.join('\n')).digest('base64').slice(0, 12);
}
