import { findingOf, type Finding } from './findings';
import { MOST_TEXT, readMarkdownPage, sectionRange, textIn, withoutEnd, type LineRange, type MarkdownPage, type PageHeading } from './markdown-page';
import { endMark } from './parse-pages';

export const CHAPTER = 'Architecture change';

/** The chapter's own lines, counted from 0, its heading and its last line included. */
export interface ChapterText extends LineRange {
  /** Those lines with LF, without the empty ones at the end. Read alone it says the same; only the title stands above it. */
  readonly text: string;
}

/** The one chapter of a text, as `parseChange` goes on with it. */
export interface FoundChapter {
  readonly page: MarkdownPage;
  readonly heading: PageHeading;
  readonly lines: readonly string[];
  /** The first line of each code block, and the line after it. */
  readonly blocks: ReadonlyMap<number, number>;
  /** The line `<!-- end of pages -->`; null = there is none. */
  readonly end: number | null;
  /** The line the text around goes on with when no such line ends the chapter before. */
  readonly next: number;
}

/** Finds the chapter by its heading, in every form Markdown has for one. Two of them are none: nobody knows which is meant. */
export function findChapter(text: string): FoundChapter | Finding {
  if (text.length > MOST_TEXT) {
    return findingOf('too_large', 1);
  }
  const page = readMarkdownPage(text.replace(/^\uFEFF/, ''));
  const [heading, second] = page.headings.filter((one) => one.text.toLowerCase() === CHAPTER.toLowerCase());
  if (heading === undefined || second !== undefined) {
    return second === undefined ? findingOf('no_chapter', 1) : findingOf('two_chapters', second.at + 1);
  }
  const { to: next } = sectionRange(heading);
  const lines = page.lines.map(withoutEnd);
  const blocks = codeBlocks(page);
  return { page, heading, lines, blocks, next, end: endMark(lines, { from: heading.at + 1, to: next }, blocks) };
}

/** Exactly the text `parseChange` reads as the chapter, for whoever keeps a confirmation; a finding when there is not one chapter. */
export function chapterOf(text: string): ChapterText | Finding {
  const found = findChapter(text);
  if ('kind' in found) {
    return found;
  }
  const range = { from: found.heading.at, to: found.end === null ? found.next : found.end + 1 };
  return { ...range, text: textIn(found.page, range) };
}

const codeBlocks = ({ tokens, bodyAt }: MarkdownPage): ReadonlyMap<number, number> =>
  new Map(tokens.flatMap(({ type, level, map }) => (type === 'fence' && level === 0 && map ? [[bodyAt + map[0], bodyAt + map[1]] as const] : [])));
