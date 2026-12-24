/**
 * A page as its lines and its headings. The headings are the ones Markdown sees: not a `#` in a code block or a
 * comment, but also one that is underlined. Those inside a list or a quotation divide nothing and are left out.
 */
import MarkdownIt from 'markdown-it';
import { frontmatterEnd } from '../frontmatter-end';

const markdown = new MarkdownIt({ html: true });
export type MarkdownToken = ReturnType<typeof markdown.parse>[number];

export interface PageHeading {
  /** The line it begins on, from 0. */
  readonly at: number;
  readonly level: number;
  readonly text: string;
  /** The headings it stands below, the highest first. */
  readonly above: readonly { readonly level: number; readonly text: string }[];
}

export interface MarkdownPage {
  /** Each with its line end; the last one may have none. */
  readonly lines: readonly string[];
  readonly headings: readonly PageHeading[];
  readonly tokens: readonly MarkdownToken[];
  /** The number of lines the frontmatter takes: tokens count from there. */
  readonly bodyAt: number;
}

/** From line `from` up to, not including, line `to`. */
export interface LineRange {
  readonly from: number;
  readonly to: number;
}

/** The line breaks Markdown knows, so that the lines here are the ones its reader counts. */
const LINE = /[^\r\n]*(?:\r\n|\r|\n)|[^\r\n]+$/g;
export const linesOf = (text: string): readonly string[] => text.match(LINE) ?? [];
export const withoutEnd = (line: string): string => line.replace(/[\r\n]+$/, '');
export const isBlank = (line: string | undefined): boolean => line === undefined || line.trim() === '';

/** `text` without a byte order mark. */
export function readMarkdownPage(text: string): MarkdownPage {
  const end = frontmatterEnd(text);
  const bodyAt = linesOf(text.slice(0, end)).length;
  const tokens = markdown.parse(text.slice(end), {});
  const headings: PageHeading[] = [];
  const open: { level: number; text: string }[] = [];
  tokens.forEach((token, i) => {
    if (token.type !== 'heading_open' || token.level !== 0 || !token.map) {
      return;
    }
    const heading = { level: Number(token.tag.slice(1)), text: (tokens[i + 1]?.content ?? '').trim() };
    while ((open.at(-1)?.level ?? 0) >= heading.level) {
      open.pop();
    }
    headings.push({ at: bodyAt + token.map[0], ...heading, above: [...open] });
    open.push(heading);
  });
  return { lines: linesOf(text), headings, tokens, bodyAt };
}

export const nameOf = ({ level, text }: Pick<PageHeading, 'level' | 'text'>): string => `${'#'.repeat(level)} ${text}`;

/** The headings an address such as `## Above > ### Heading` can mean; the steps between may be left out. */
export function headingsAt({ headings }: MarkdownPage, address: string): readonly PageHeading[] {
  const steps = address.split(/ > (?=#{1,6} )/).map((step) => step.trim().replace(/\s+#+$/, ''));
  const last = steps.pop();
  return headings.filter((heading) => {
    let next = 0;
    heading.above.forEach((one) => {
      next += nameOf(one) === steps[next] ? 1 : 0;
    });
    return nameOf(heading) === last && next === steps.length;
  });
}

/** A section with all that stands below its heading: up to the next heading of the same or a higher level. */
export function sectionRange({ headings, lines }: MarkdownPage, { at, level }: PageHeading): LineRange {
  return { from: at, to: headings.find((next) => next.at > at && next.level <= level)?.at ?? lines.length };
}

/** A heading with its own text only: up to the next heading of any level. */
export function introRange({ headings, lines }: MarkdownPage, { at }: PageHeading): LineRange {
  return { from: at, to: headings.find((next) => next.at > at)?.at ?? lines.length };
}

/** The text of some lines with LF and without the empty lines at its end. */
export function textIn({ lines }: MarkdownPage, { from, to }: LineRange): string {
  return lines.slice(from, to).map(withoutEnd).join('\n').replace(/\s+$/, '');
}

/** Whether a code block runs to the end because nothing closes it. */
export function hasOpenFence({ tokens, lines, bodyAt }: MarkdownPage): boolean {
  return tokens.some(({ type, map, markup, level }) => {
    if (type !== 'fence' || !map || level !== 0) {
      return false;
    }
    const last = withoutEnd(lines[bodyAt + map[1] - 1] ?? '').trim();
    return map[1] - map[0] < 2 || !last.startsWith(markup) || last.replaceAll(markup.charAt(0), '') !== '';
  });
}
