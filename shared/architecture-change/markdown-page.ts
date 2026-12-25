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
  /** The line of the next heading of any level, or the end of the page. */
  readonly introEnd: number;
  /** The line of the next heading of the same or a higher level, or the end of the page. */
  readonly sectionEnd: number;
}

export interface MarkdownPage {
  /** Each with its line end; the last one may have none. */
  readonly lines: readonly string[];
  readonly headings: readonly PageHeading[];
  readonly byName: ReadonlyMap<string, readonly PageHeading[]>;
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
/** A change or a page with more characters than this is not worked on: the largest page of a project has a fraction of it. */
export const MOST_TEXT = 400_000;
/** `push(...items)` fails for very many. */
export function append<T>(to: T[], items: readonly T[]): void {
  for (const item of items) {
    to.push(item);
  }
}

export const isBlank = (line: string | undefined): boolean => line === undefined || line.trim() === '';

/** `text` without a byte order mark. */
export function readMarkdownPage(text: string): MarkdownPage {
  const end = frontmatterEnd(text);
  const bodyAt = linesOf(text.slice(0, end)).length;
  const tokens = markdown.parse(text.slice(end), {});
  const lines = linesOf(text);
  const headings: { -readonly [Key in keyof PageHeading]: PageHeading[Key] }[] = [];
  const open: (typeof headings)[number][] = [];
  tokens.forEach((token, i) => {
    if (token.type !== 'heading_open' || token.level !== 0 || !token.map) {
      return;
    }
    const heading = { level: Number(token.tag.slice(1)), text: (tokens[i + 1]?.content ?? '').trim() };
    const at = bodyAt + token.map[0];
    while ((open.at(-1)?.level ?? 0) >= heading.level) {
      (open.pop() ?? { sectionEnd: 0 }).sectionEnd = at;
    }
    const last = headings.at(-1);
    if (last !== undefined) {
      last.introEnd = at;
    }
    const own = { at, ...heading, above: open.map((one) => ({ level: one.level, text: one.text })), introEnd: lines.length, sectionEnd: lines.length };
    headings.push(own);
    open.push(own);
  });
  const byName = new Map<string, PageHeading[]>();
  for (const heading of headings) {
    const same = byName.get(nameOf(heading));
    if (same === undefined) {
      byName.set(nameOf(heading), [heading]);
    } else {
      same.push(heading);
    }
  }
  return { lines, headings, byName, tokens, bodyAt };
}

export const nameOf = ({ level, text }: Pick<PageHeading, 'level' | 'text'>): string => `${'#'.repeat(level)} ${text}`;

/** `## Heading ##` is `## Heading`. */
function withoutClosing(step: string): string {
  const text = step.trim();
  const open = text.replace(/(?<!#)#+$/, '');
  return open !== text && /\s$/.test(open) ? open.trimEnd() : text;
}

/** The headings an address such as `## Above > ### Heading` can mean; the steps between may be left out. */
export function headingsAt({ byName }: MarkdownPage, address: string): readonly PageHeading[] {
  const steps = address.split(/ > (?=#{1,6} )/).map(withoutClosing);
  const last = steps.pop() ?? '';
  return (byName.get(last) ?? []).filter((heading) => {
    let next = 0;
    heading.above.forEach((one) => {
      next += nameOf(one) === steps[next] ? 1 : 0;
    });
    return next === steps.length;
  });
}

/** A section with all that stands below its heading: up to the next heading of the same or a higher level. */
export const sectionRange = ({ at, sectionEnd }: PageHeading): LineRange => ({ from: at, to: sectionEnd });

/** A heading with its own text only: up to the next heading of any level. */
export const introRange = ({ at, introEnd }: PageHeading): LineRange => ({ from: at, to: introEnd });

/** The text of some lines with LF and without the empty lines at its end. */
export function textIn({ lines }: MarkdownPage, { from, to }: LineRange): string {
  return lines.slice(from, to).map(withoutEnd).join('\n').trimEnd();
}

/** Whether a code block runs to the end because nothing closes it. */
export const hasOpenFence = (page: MarkdownPage): boolean => page.tokens.some((token) => token.type === 'fence' && token.level === 0 && isOpenFence(page, token));

export function isOpenFence({ lines, bodyAt }: MarkdownPage, { map, markup }: MarkdownToken): boolean {
  if (!map) {
    return false;
  }
  const last = withoutEnd(lines[bodyAt + map[1] - 1] ?? '').trim();
  return map[1] - map[0] < 2 || !last.startsWith(markup) || last.replaceAll(markup.charAt(0), '') !== '';
}
