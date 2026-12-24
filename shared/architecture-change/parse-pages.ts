import { findingOf, type Finding } from './findings';
import { hasOpenFence, isBlank, nameOf, readMarkdownPage, withoutEnd, type MarkdownPage } from './markdown-page';
import type { PagePlace, PageStep } from './planned-change';

const BEGINS = /^\s*<!--\s*(?:page:|end of pages)/;
const PAGE = /^<!-- page: (\S+?)(?:; (?:(new|gone)|(was|intro|after|before|gone): (#{1,6} .+?)))? -->\s*$/;
export const END = '<!-- end of pages -->';
const PLACES = { was: 'section', intro: 'intro', after: 'after', before: 'before', gone: 'gone' } as const;

/** A line of its own that says which place of which page the text below it is for, or that the texts end. */
export interface PageMark {
  readonly at: number;
  readonly text: string;
}

/** The page lines Markdown reads as comments of their own, and those that lie in something else. */
export function pageMarks({ tokens, lines, bodyAt }: MarkdownPage): { readonly marks: readonly PageMark[]; readonly hidden: readonly PageMark[] } {
  const own = new Set(tokens.flatMap(({ type, level, map }) => (type === 'html_block' && level === 0 && map ? [bodyAt + map[0]] : [])));
  const all = lines.flatMap((line, at) => (BEGINS.test(line) ? [{ at, text: withoutEnd(line).trim() }] : []));
  return { marks: all.filter(({ at }) => own.has(at)), hidden: all.filter(({ at }) => !own.has(at)) };
}

/** Where a page may lie: below the project, and nothing but Markdown. The path is written to when the text is woven in. */
const isPagePath = (path: string): boolean => /^[^\\:*?"<>|]+\.md$/i.test(path) && path.split('/').every((part) => part !== '' && part !== '.' && part !== '..');

/** The page texts between the marks; the last one has to be followed by the end line. */
export function stepsOf(page: MarkdownPage, marks: readonly PageMark[]): { readonly steps: readonly PageStep[]; readonly findings: readonly Finding[] } {
  const findings: Finding[] = [];
  const end = marks.findIndex(({ text }) => text === END);
  if (marks.length > 0 && end < 0) {
    findings.push(findingOf('no_end', (marks.at(-1)?.at ?? 0) + 1));
  }
  const last = end < 0 ? marks.length : end;
  marks.slice(last + 1).forEach(({ at, text }) => findings.push(findingOf('stray_page', at + 1, { name: text })));
  const steps = marks.slice(0, last).flatMap((mark, i) => {
    const step = stepOf(mark, bodyOf(page, mark.at + 1, marks[i + 1]?.at ?? page.lines.length));
    findings.push(...(step === null ? [findingOf('unreadable_page', mark.at + 1, { name: mark.text })] : textFindings(step)));
    return step === null ? [] : [step];
  });
  return { steps, findings };
}

function bodyOf({ lines }: MarkdownPage, from: number, to: number): string {
  let [first, last] = [from, to];
  while (first < last && isBlank(lines[first])) {
    first++;
  }
  while (last > first && isBlank(lines[last - 1])) {
    last--;
  }
  return lines.slice(first, last).map(withoutEnd).join('\n');
}

function stepOf({ at, text: mark }: PageMark, text: string): PageStep | null {
  const [, page, whole, place, address = ''] = PAGE.exec(mark) ?? [];
  if (page === undefined || !isPagePath(page)) {
    return null;
  }
  const line = at + 1;
  if (whole !== undefined) {
    return { page, place: whole === 'new' ? 'new_page' : 'gone_page', heading: '', text, line };
  }
  if (place !== undefined) {
    return { page, place: PLACES[place as keyof typeof PLACES], heading: address, text, line };
  }
  const first = readMarkdownPage(text).headings[0];
  return { page, place: 'section', heading: first === undefined ? '' : nameOf(first), text, line };
}

const GOES: readonly PagePlace[] = ['gone', 'gone_page'];

/** Whether the text stands for one place and can be read by itself. */
function textFindings({ page, place, heading, text, line }: PageStep): readonly Finding[] {
  const name = heading === '' ? page : `"${heading}"`;
  if (GOES.includes(place)) {
    return text === '' ? [] : [findingOf('text_of_gone', line, { name })];
  }
  if (text === '') {
    return [findingOf('no_text', line, { name })];
  }
  const own = readMarkdownPage(text);
  const open = hasOpenFence(own) ? [findingOf('open_fence', line, { name })] : [];
  if (place === 'new_page') {
    return open;
  }
  const [first, ...others] = own.headings;
  if (first === undefined || first.at !== 0 || own.bodyAt !== 0) {
    return [findingOf('no_heading', line, { name }), ...open];
  }
  const second = others.find(({ level }) => place === 'intro' || level <= first.level);
  return second === undefined ? open : [findingOf('two_sections', line, { name, other: nameOf(second) }), ...open];
}
