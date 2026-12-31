import { compileSectionMatcher, type SectionMarks } from './match.js';
import { sectionRecordsFor } from './section-records.js';
import type { HitMark, SearchableSection, TagSearchQuery } from './types.js';

/** The change of one note's text. */
export interface ContentPatch {
  before: string;
  after: string;
  occurrences: number;
  /** Sections the search shows as matches. */
  sections: number;
}

export interface NoteReplacement {
  /** Null when nothing is replaced. */
  patch: ContentPatch | null;
  /** Sections the search shows as matches in which nothing can be replaced. */
  unreplaced: number;
}

/**
 * Replace in ONE note: the sections are cut and matched anew from THIS text, and exactly the places the search marks there
 * are changed, in their lines. A match in the file's name, and one of a pattern that runs over a line's end, is shown but
 * not replaced, and counted in `unreplaced`. The replacement is taken as it is written. Expects LF line ends; the caller
 * restores CRLF. Only what he typed is replaced: other forms of a word are not looked for, whatever the query says.
 */
export function replaceInNote(path: string, content: string, query: TagSearchQuery, replacement: string): NoteReplacement {
  const matcher = query.text.trim() === '' ? null : compileSectionMatcher({ ...query, match: { ...query.match, forms: false } });
  const lines = content.split('\n');
  let occurrences = 0;
  let sections = 0;
  let unreplaced = 0;
  for (const record of matcher === null ? [] : sectionRecordsFor(path, content)) {
    if (!matcher!.matches(record)) {
      continue;
    }
    sections++;
    const done = changeSection(lines, record, matcher!.marks(record), replacement);
    occurrences += done;
    unreplaced += done === 0 ? 1 : 0;
  }
  return { patch: occurrences === 0 ? null : { before: content, after: lines.join('\n'), occurrences, sections }, unreplaced };
}

/** Changes one section's lines in place; how many places it changed. */
function changeSection(lines: string[], section: SearchableSection, marks: SectionMarks, replacement: string): number {
  const own = (list: readonly HitMark[]): HitMark[] => list.filter((mark) => mark.kind === undefined);
  let done = 0;
  const headingLine = section.line - 1;
  const start = lines[headingLine]?.indexOf(section.heading, /^#*[ \t]*/.exec(lines[headingLine]!)![0].length) ?? -1;
  const inHeading = own(marks.heading);
  if (inHeading.length > 0 && start !== -1) {
    lines[headingLine] = change(lines[headingLine]!, start, inHeading, replacement);
    done += inHeading.length;
  }
  const inText = own(marks.text);
  let at = 0;
  for (const [i, line] of section.text.split('\n').entries()) {
    const here = inText.filter((mark) => mark.from >= at && mark.to <= at + line.length).map((mark) => ({ from: mark.from - at, to: mark.to - at }));
    const row = (section.textLine ?? section.line + 1) - 1 + i;
    // The section's text begins after the indent of its first line.
    const column = i === 0 ? (section.textColumn ?? 0) : 0;
    if (here.length > 0 && lines[row]?.startsWith(line, column) === true) {
      lines[row] = change(lines[row]!, column, here, replacement);
      done += here.length;
    }
    at += line.length + 1;
  }
  return done;
}

function change(line: string, start: number, places: readonly { from: number; to: number }[], replacement: string): string {
  let out = '';
  let done = 0;
  for (const { from, to } of places) {
    out += line.slice(done, start + from) + replacement;
    done = start + to;
  }
  return out + line.slice(done);
}

export function patchContent(path: string, content: string, query: TagSearchQuery, replacement: string): ContentPatch | null {
  return replaceInNote(path, content, query, replacement).patch;
}
