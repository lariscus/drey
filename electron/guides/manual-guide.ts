/**
 * The guide `manual` (ADR-0175): the user manual Drey ships, read chapter by chapter. Without a chapter it answers with
 * the table of contents; a chapter is asked for by its number, its heading or its anchor, and so is a section of one.
 */
import { fencedLineFlags } from '../../shared/markdown/fences';
import type { PluginGuide } from '../../shared/plugin-api';
import { GUIDE_TEXT_MAX_CHARS } from './guide-registry';

interface Part {
  /** 2: a chapter, 3: a section of one. */
  readonly level: number;
  readonly title: string;
  readonly names: readonly string[];
  readonly text: string;
}

const HEADING = /^(#{2,3})[ \t]+(.+?)[ \t]*$/;
const ANCHOR = /[ \t]*\{#([\w-]+)\}$/;
const PICTURE = /^!\[[^\]]*\]\([^)]*\)[ \t]*$/;

const plain = (name: string): string => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function namesOf(title: string, anchor: string | undefined): string[] {
  const number = /^(\d+)\.\s+(.*)$/.exec(title);
  return [title, ...(number === null ? [] : [number[1]!, number[2]!]), ...(anchor === undefined ? [] : [anchor])].map(plain);
}

/** The numbered chapters of the manual and their sections, in order; a chapter's text holds its sections. */
export function partsOf(manual: string): readonly Part[] {
  const lines = manual.split(/\r?\n/);
  const fenced = fencedLineFlags(lines);
  const heads = lines.flatMap((line, at) => {
    const match = fenced[at] === true ? null : HEADING.exec(line);
    return match === null ? [] : [{ at, level: match[1]!.length, heading: match[2]! }];
  });
  return heads.map(({ at, level, heading }, index) => {
    const end = heads.slice(index + 1).find((next) => next.level <= level)?.at ?? lines.length;
    const anchor = ANCHOR.exec(heading)?.[1];
    const title = heading.replace(ANCHOR, '');
    const body = lines.slice(at + 1, end).filter((line, offset) => fenced[at + 1 + offset] === true || !(PICTURE.test(line) || line === '---'));
    return { level, title, names: namesOf(title, anchor), text: `${'#'.repeat(level)} ${title}\n${body.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}` };
  });
}

/** What one reading gives of a part: all of it, or of a chapter too long for that its beginning and the names of its sections. */
export function readingOf(parts: readonly Part[], part: Part): string {
  if (part.text.length <= GUIDE_TEXT_MAX_CHARS || part.level > 2) {
    return part.text;
  }
  const after = parts.slice(parts.indexOf(part) + 1);
  const next = after.findIndex(({ level }) => level === 2);
  const sections = next < 0 ? after : after.slice(0, next);
  const beginning = part.text.split(`\n### ${sections[0]?.title ?? ''}`)[0]!.trimEnd();
  return `${beginning}\n\nThis chapter is read section by section, with guide_read and a heading as \`chapter\`:\n${sections.map(({ title }) => `- ${title}`).join('\n')}`;
}

function contentsOf(parts: readonly Part[]): string {
  const lines = parts.map(({ level, title }) => (level === 2 ? title : `   - ${title}`));
  return `The user manual of Drey, written for the owner. Read a chapter or a section with guide_read, the id "manual" and its number or heading as \`chapter\`. Answer from what stands there.\n\n${lines.join('\n')}`;
}

/** The part asked for: by a name of its own, else the one whose title holds the words. */
function find(parts: readonly Part[], chapter: string): readonly Part[] {
  const asked = plain(chapter);
  const exact = parts.find(({ names }) => names.includes(asked));
  return exact !== undefined ? [exact] : asked === '' ? [] : parts.filter(({ names }) => names[0]!.includes(asked));
}

export function manualGuide(readManual: () => Promise<string>): PluginGuide {
  return {
    id: 'manual',
    when: 'how the owner does something in Drey: its user manual, chapter by chapter',
    text: async ({ chapter }) => {
      const parts = partsOf(await readManual());
      if (chapter === undefined) {
        return contentsOf(parts);
      }
      const found = find(parts, chapter);
      if (found.length === 1) {
        return readingOf(parts, found[0]!);
      }
      return found.length === 0
        ? `Error: the manual has no chapter "${chapter.slice(0, 60)}".\n\n${contentsOf(parts)}`
        : `Error: several parts of the manual match "${chapter.slice(0, 60)}"; ask for one of them:\n${found.map(({ title }) => `- ${title}`).join('\n')}`;
    },
  };
}
