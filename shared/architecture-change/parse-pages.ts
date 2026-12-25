import { findingOf, type Finding } from './findings';
import { hasOpenFence, isBlank, isOpenFence, nameOf, readMarkdownPage, withoutEnd, type LineRange, type MarkdownPage, type MarkdownToken } from './markdown-page';
import { hiddenSigns } from './hidden-signs';
import { isPagePath } from './page-path';
import type { PagePlace, PageStep } from './planned-change';

/** Every comment that begins with the word: one that is written wrongly must not pass for an ordinary comment. */
const BEGINS = /^\s*<!--\s*pages?\b/i;
const PAGE = /^<!--\s*page:\s*(.+?\.md)\s*(?:;\s*(?:(new|gone)|(was|intro|after|before|gone):\s*(#{1,6} .+?)))?\s*-->\s*$/i;
/** No page line is longer; a longer one would keep the patterns busy for minutes. */
const MOST_LINE = 2000;
/** The same without a slip of form. */
const EXACT = /^<!-- page: .+?\.md(?:; (?:new|gone|(?:was|intro|after|before|gone): #{1,6} .+?))? -->$/;
const PLACES: Readonly<Record<string, PagePlace>> = { was: 'section', intro: 'intro', after: 'after', before: 'before', gone: 'gone' };
/** What the fence around a page text may be called. */
const TEXT_FENCE = /^(?:markdown|md)?$/i;
/** A fence as every reader of a host text may see it, also behind a list mark or a quotation mark. */
const FENCE_LINE = /^[ \t>*+\-\d.)]*(`{3,}|~{3,})/;

/** The last line of a chapter that changes something. */
const END = /^ {0,3}<!--\s*end of pages\s*-->\s*$/i;

/** Where the chapter ends: its last line, unless that stands in a code block. */
export function endMark(lines: readonly string[], { from, to }: LineRange, blocks: ReadonlyMap<number, number>): number | null {
  for (let at = from; at < to; at = blocks.get(at) ?? at + 1) {
    if (END.test(lines[at] ?? '')) {
      return at;
    }
  }
  return null;
}

/** The first page line of the chapter; the list ends there. */
export function firstMark({ lines }: MarkdownPage, { from, to }: LineRange): number {
  const at = lines.slice(from, to).findIndex((line) => BEGINS.test(line));
  return at < 0 ? to : from + at;
}

/** Page lines outside the chapter, but for those in a code block, where they are an example. */
export function strayMarks({ lines, tokens, bodyAt }: MarkdownPage, chapter: LineRange): readonly Finding[] {
  const own = tokens.flatMap(({ type, level, map }) => (type === 'html_block' && level === 0 && map ? [bodyAt + map[0]] : []));
  return own
    .filter((at) => (at < chapter.from || at >= chapter.to) && BEGINS.test(lines[at] ?? ''))
    .map((at) => findingOf('stray_page', at + 1, { name: withoutEnd(lines[at] ?? '').trim() }));
}

/** Reads the page lines and the text in the code block below each. Every other line there is a finding. */
export class PageTexts {
  readonly steps: PageStep[] = [];
  readonly findings: Finding[] = [];
  private readonly fences: ReadonlyMap<number, MarkdownToken>;
  /** The step whose text has not come yet. */
  private open: PageStep | null = null;
  private outside = false;

  constructor(private readonly page: MarkdownPage) {
    this.fences = new Map(page.tokens.flatMap((token) => (token.type === 'fence' && token.level === 0 && token.map ? [[page.bodyAt + token.map[0], token] as const] : [])));
  }

  read({ from, to }: LineRange): this {
    for (let at = from; at < to; at++) {
      const line = withoutEnd(this.page.lines[at] ?? '');
      const fence = this.fences.get(at);
      if (BEGINS.test(line)) {
        this.close();
        this.outside = false;
        this.mark(line.trim(), at + 1);
      } else if (fence?.map && this.open !== null && this.open.text === '' && TEXT_FENCE.test(fence.info.trim())) {
        this.take(this.open, fence);
        at = this.page.bodyAt + fence.map[1] - 1;
        this.outside = false;
      } else if (!isBlank(line) && !this.outside) {
        this.findings.push(findingOf('text_outside', at + 1, { name: line.trim().slice(0, 120) }));
        this.outside = true;
      }
    }
    this.close();
    return this;
  }

  private mark(text: string, line: number): void {
    const [, page, whole, place, address = ''] = (text.length > MOST_LINE ? null : PAGE.exec(text)) ?? [];
    if (page === undefined || !isPagePath(page)) {
      this.findings.push(findingOf('unreadable_page', line, { name: text.slice(0, MOST_LINE) }));
      this.outside = true;
      return;
    }
    if (!EXACT.test(text)) {
      this.findings.push(findingOf('loose_form', line, { name: text }));
    }
    const to = whole?.toLowerCase();
    this.open = { page, place: to === 'new' ? 'new_page' : to === 'gone' ? 'gone_page' : (PLACES[place?.toLowerCase() ?? ''] ?? 'section'), heading: address, text: '', line };
  }

  private take(step: PageStep, fence: MarkdownToken): void {
    const inside = fence.content.split('\n');
    const text = withoutBlankEnds(inside);
    const first = step.place === 'section' && step.heading === '' ? readMarkdownPage(text).headings[0] : undefined;
    this.open = { ...step, text, heading: first === undefined ? step.heading : nameOf(first) };
    const name = shownName(this.open);
    if (isOpenFence(this.page, fence)) {
      this.findings.push(findingOf('open_text', step.line, { name }));
    }
    if (inside.some((line) => (FENCE_LINE.exec(line)?.[1] ?? '').length >= fence.markup.length)) {
      this.findings.push(findingOf('short_fence', step.line, { name }));
    }
    const hidden = hiddenSigns(inside);
    if (hidden !== null) {
      this.findings.push(findingOf('hidden_signs', this.page.bodyAt + (fence.map?.[0] ?? 0) + 2 + hidden.at, { name, other: hidden.signs }));
    }
  }

  private close(): void {
    if (this.open !== null) {
      this.steps.push(this.open);
      this.findings.push(...textFindings(this.open));
      this.open = null;
    }
  }
}

function withoutBlankEnds(lines: readonly string[]): string {
  let [first, last] = [0, lines.length];
  while (first < last && isBlank(lines[first])) {
    first++;
  }
  while (last > first && isBlank(lines[last - 1])) {
    last--;
  }
  return lines.slice(first, last).join('\n');
}

const shownName = ({ heading, page }: PageStep): string => (heading === '' ? page : `"${heading}"`);

/** Whether the text stands for one place and can be read by itself. */
function textFindings(step: PageStep): readonly Finding[] {
  const { place, text, line } = step;
  const name = shownName(step);
  if (place === 'gone' || place === 'gone_page') {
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
