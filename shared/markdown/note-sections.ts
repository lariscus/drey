/**
 * A note split into sections (req-311, concept-apply-draft.md §2): the unit
 * of a concept note's delta. Pure — no model, no IO — and in `shared/` so
 * the tickets plugin's renderer, the engine and any other plugin that wants
 * the sections of a note (the Assistant's outline, req-349) reach one
 * implementation without importing across plugins.
 *
 * The rules, fixed here so every reader agrees:
 *
 *  - A **section** is a level-2 or level-3 ATX heading and its own text, up
 *    to the next heading of level 1–3. Sub-sections are separate sections
 *    (a changed `###` does not mark its `##`); level 4–6 headings belong to
 *    the text of the section around them.
 *  - Everything else — frontmatter, the `#` title, prose before the first
 *    section, prose under a later `#` heading — is the **preamble**, one
 *    pseudo-section, so no line of a note escapes the delta.
 *  - A heading line inside a fenced block is not a heading (the same
 *    fence rule as the ticket parsers, `fences.ts`); a leading
 *    frontmatter block is metadata, not body.
 *  - A section is addressed by its heading text plus its **occurrence**
 *    among sections of the same text (0 for the first), the way the
 *    Outline keys a node. A level change keeps the identity (the heading
 *    line is part of the text, so it reads as changed).
 *  - Text is compared with `\n` line ends and without trailing blank lines.
 */
import { fencedLineFlags } from './fences';
import { frontmatterLineCount } from '../frontmatter-end';

export interface NoteSection {
  /** `title` + `\u0000` + occurrence: stable while the note is edited elsewhere. */
  readonly key: string;
  /** Heading text without the markers and closing `#`s. */
  readonly title: string;
  readonly level: 2 | 3;
  /** 0 for the first section of this title, 1 for the second, … */
  readonly occurrence: number;
  /** 1-based line of the heading in the note. */
  readonly line: number;
  /** The heading line and the text up to the next section boundary, `\n` ends, trailing blank lines trimmed. */
  readonly text: string;
}

export interface SplitNote {
  /** The text outside every section, `\n` ends, trailing blank lines trimmed; '' when there is none. */
  readonly preamble: string;
  readonly sections: readonly NoteSection[];
}

const HEADING = /^(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/;

/** One heading of a note, outside frontmatter and fenced blocks. */
export interface NoteHeading {
  /** 1 to 6, from the `#` run. */
  readonly level: number;
  /** Heading text without the markers and closing `#`s. */
  readonly title: string;
  /** 1-based line of the heading in the note. */
  readonly line: number;
}

/** Every heading of `content` by the rules above, in document order: what {@link splitNoteSections} splits at. */
export function noteHeadings(content: string): NoteHeading[] {
  return headingsIn(content.replace(/\r\n?/g, '\n'));
}

function headingsIn(text: string): NoteHeading[] {
  const lines = text.split('\n');
  const fenced = fencedLineFlags(lines);
  const headings: NoteHeading[] = [];
  for (let i = frontmatterLineCount(text); i < lines.length; i++) {
    const match = fenced[i] === true ? null : HEADING.exec(lines[i]!);
    if (match !== null) {
      headings.push({ level: match[1]!.length, title: match[2]!, line: i + 1 });
    }
  }
  return headings;
}

/** The address of a section: its heading text and which occurrence of it. */
export function sectionKey(title: string, occurrence: number): string {
  return `${title}\u0000${occurrence}`;
}

function joined(lines: readonly string[]): string {
  let end = lines.length;
  while (end > 0 && lines[end - 1]!.trim() === '') {
    end--;
  }
  return lines.slice(0, end).join('\n');
}

interface Open {
  readonly title: string;
  readonly level: 2 | 3;
  readonly occurrence: number;
  readonly line: number;
  readonly lines: string[];
}

export function splitNoteSections(content: string): SplitNote {
  const text = content.replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  const headings = new Map(headingsIn(text).map((heading) => [heading.line, heading]));
  const preamble: string[] = [];
  const sections: NoteSection[] = [];
  const seen = new Map<string, number>();
  let open: Open | null = null;

  const close = (): void => {
    if (open !== null) {
      sections.push({
        key: sectionKey(open.title, open.occurrence),
        title: open.title,
        level: open.level,
        occurrence: open.occurrence,
        line: open.line,
        text: joined(open.lines),
      });
      open = null;
    }
  };

  for (const [i, line] of lines.entries()) {
    const heading = headings.get(i + 1);
    if (heading !== undefined && heading.level <= 3) {
      const { level, title } = heading;
      close();
      if (level === 1) {
        preamble.push(line);
        continue;
      }
      const occurrence = seen.get(title) ?? 0;
      seen.set(title, occurrence + 1);
      open = { title, level: level as 2 | 3, occurrence, line: i + 1, lines: [line] };
      continue;
    }
    (open === null ? preamble : open.lines).push(line);
  }
  close();
  return { preamble: joined(preamble), sections };
}
