import { lineEndingOf } from '../line-endings';
import { findingOf, type Finding, type FindingKind } from './findings';
import { append, introRange, isBlank, nameOf, readMarkdownPage, textIn, withoutEnd, type LineRange, type MarkdownPage, type PageHeading } from './markdown-page';
import { droppedHeadings, isWithin, overlaps, type Place } from './weave-places';
import type { Woven } from './weave';

const pathOf = ({ above, ...own }: PageHeading): string => [...above, own].map(nameOf).join(' > ');
/** So much of a line names a place. */
const SHOWN = 120;

/** Puts the texts of the steps into a page, and gives it only when the rest of the page is still read as before. */
export class WovenPage {
  private readonly out: string[] = [];
  /** The headings the new page has to have, in their order. */
  private readonly expected: string[] = [];
  /** The lines that stay: where they stood, and where they stand now. */
  private readonly stayed: { readonly before: LineRange; readonly after: LineRange }[] = [];
  /** Where the text of a step stands now. */
  private readonly put = new Map<Place, LineRange>();
  private readonly eol: string;
  private readonly places: readonly Place[];

  constructor(
    private readonly page: MarkdownPage,
    private readonly all: readonly Place[],
  ) {
    this.eol = lineEndingOf(page.lines.join(''));
    this.places = all.filter((place) => !all.some((outer) => isWithin(place, outer)));
  }

  weave(): Woven<string> {
    const before = [...overlaps(this.all), ...droppedHeadings(this.page, this.all)];
    if (before.length > 0) {
      return { woven: false, findings: before };
    }
    let next = 0;
    for (const place of this.places) {
      this.keep(next, place.from);
      this.write(place);
      next = place.to;
    }
    this.keep(next, this.page.lines.length);
    this.endAsBefore(next);
    const after = readMarkdownPage(this.out.join(''));
    const findings = [...this.misread(after), ...this.misplaced(after), ...this.doubled(after)];
    return findings.length > 0 ? { woven: false, findings } : { woven: true, result: this.out.join('') };
  }

  private keep(from: number, to: number): void {
    if (from < to) {
      const { lines, headings } = this.page;
      // A new section or one that went ends without the empty line a heading wants before it.
      if (this.places.some((place) => place.to === from)) {
        this.emptyLine();
      }
      const start = this.out.length;
      append(this.out, lines.slice(from, to));
      this.stayed.push({ before: { from, to }, after: { from: start, to: this.out.length } });
      append(this.expected, headings.filter(({ at }) => at >= from && at < to).map(nameOf));
    }
  }

  private write(place: Place): void {
    const { step, from, to } = place;
    if (step.text === '') {
      return;
    }
    // Beside lines of its own the page keeps its form; beside another new text there has to be an empty line.
    if (from === to || this.places.some((before) => before !== place && before.to === from)) {
      this.emptyLine();
    } else {
      this.closeLine();
    }
    const start = this.out.length;
    append(this.out, step.text.split('\n').map((line) => line + this.eol));
    this.put.set(place, { from: start, to: this.out.length });
    append(this.expected, readMarkdownPage(step.text).headings.map(nameOf));
    let end = to;
    while (end > from && isBlank(this.page.lines[end - 1])) {
      end--;
    }
    append(this.out, this.page.lines.slice(end, to));
  }

  private emptyLine(): void {
    this.closeLine();
    if (this.out.length > 0 && !isBlank(this.out.at(-1))) {
      this.out.push(this.eol);
    }
  }

  private closeLine(): void {
    const last = this.out.at(-1);
    if (last !== undefined && withoutEnd(last) === last) {
      this.out[this.out.length - 1] = last + this.eol;
    }
  }

  /** Where the end of the page changed, it ends with a line break or without one as it did. */
  private endAsBefore(next: number): void {
    const { lines } = this.page;
    const last = lines.at(-1) ?? '';
    if (next < lines.length || this.places.length === 0) {
      return;
    }
    if (this.places.at(-1)?.step.text === '') {
      while (this.out.length > 0 && isBlank(this.out.at(-1))) {
        this.out.pop();
      }
    }
    this.closeLine();
    if (withoutEnd(last) === last && this.out.length > 0) {
      this.out.push(withoutEnd(this.out.pop() ?? ''));
    }
  }

  /** Text that is not closed, an underline or a link definition would turn a place that stays into something else. */
  private misread(after: MarkdownPage): readonly Finding[] {
    const names = after.headings.map(nameOf);
    const at = [...names, ''].findIndex((name, i) => name !== (this.expected[i] ?? ''));
    if (at >= 0) {
      return [this.finding('breaks_page', this.expected[at] ?? names[at] ?? '')];
    }
    const [was, is] = [readingOf(this.page, this.stayed.map((one) => one.before)), readingOf(after, this.stayed.map((one) => one.after))];
    const other = was.findIndex(({ reading }, i) => reading !== is[i]?.reading);
    return other < 0 ? [] : [this.finding('breaks_page', was[other]?.line ?? '')];
  }

  /** What follows a new text must not come to stand below it. */
  private misplaced(after: MarkdownPage): readonly Finding[] {
    const byLine = new Map(after.headings.map((heading, i) => [heading.at, i]));
    return [...this.put].flatMap(([{ step, heading }, { from, to }]) => {
      const own = after.headings[byLine.get(from) ?? -1];
      if (own === undefined) {
        return [];
      }
      const isWrong = step.place === 'intro' ? own.level !== heading.level : own.sectionEnd > to && !isBlankBetween(after, to, own.sectionEnd);
      return isWrong ? [findingOf('splits_section', step.line, { name: nameOf(own), other: step.page })] : [];
    });
  }

  /** A section that would stand twice below one heading, or word for word at two places. */
  private doubled(after: MarkdownPage): readonly Finding[] {
    const [before, now] = [sectionKeys(this.page), sectionKeys(after)];
    const twice = [...now].filter(([key, { times }]) => times > Math.max(1, before.get(key)?.times ?? 0));
    return [...new Set(twice.map(([, { name }]) => name))].map((name) => this.finding('section_there', name));
  }

  private finding(kind: FindingKind, name: string): Finding {
    const step = (this.places.find((place) => readMarkdownPage(place.step.text).byName.has(name)) ?? this.places[0])?.step;
    return findingOf(kind, step?.line ?? 1, { name: name.slice(0, SHOWN), other: step?.page ?? '' });
  }
}

function isBlankBetween({ lines }: MarkdownPage, from: number, to: number): boolean {
  return lines.slice(from, to).every(isBlank);
}

/** How often each section stands on a page, by its path of headings and by its words. */
function sectionKeys(page: MarkdownPage): ReadonlyMap<string, { readonly name: string; readonly times: number }> {
  const keys = new Map<string, { name: string; times: number }>();
  for (const heading of page.headings) {
    const [, ...body] = textIn(page, introRange(heading)).split('\n');
    const words = body.join('\n').trim();
    for (const key of [pathOf(heading), ...(words === '' ? [] : [`${heading.text}\n${words}`])]) {
      keys.set(key, { name: nameOf(heading), times: (keys.get(key)?.times ?? 0) + 1 });
    }
  }
  return keys;
}

/**
 * What Markdown makes of some lines of a page: the words with their look and their links, block by block. Whether a line
 * break ends a comment or indented code depends on what follows, not on the lines themselves.
 */
function readingOf({ tokens, lines, bodyAt }: MarkdownPage, ranges: readonly LineRange[]): readonly { readonly reading: string; readonly line: string }[] {
  let [at, range] = [0, 0];
  return tokens.flatMap((token) => {
    at = token.map ? bodyAt + token.map[0] : at;
    while (range < ranges.length && at >= (ranges[range]?.to ?? 0)) {
      range++;
    }
    if (at < (ranges[range]?.from ?? lines.length) || range >= ranges.length) {
      return [];
    }
    const parts = (token.children ?? [token]).map(({ type, content, info, attrs }) => [type, type.endsWith('_block') ? content.trimEnd() : content, info, ...(attrs ?? []).flat()].join('\u0000'));
    return [{ reading: `${token.type}\u0001${parts.join('\u0001')}`, line: withoutEnd(lines[at] ?? '').trim() }];
  });
}
