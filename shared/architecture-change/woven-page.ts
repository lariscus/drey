import { lineEndingOf } from '../line-endings';
import { findingOf, type Finding, type FindingKind } from './findings';
import { isBlank, nameOf, readMarkdownPage, textIn, introRange, withoutEnd, type MarkdownPage, type PageHeading } from './markdown-page';
import { droppedHeadings, isWithin, overlaps, type Place } from './weave-places';
import type { Woven } from './weave';

const pathOf = ({ above, ...own }: PageHeading): string => [...above, own].map(nameOf).join(' > ');

/** Puts the texts of the steps into a page, and gives it only when the rest of the page is still read as before. */
export class WovenPage {
  private readonly out: string[] = [];
  /** The headings the new page has to have, in their order. */
  private readonly expected: string[] = [];
  /** Where the text of a step ends, by the index of its place. */
  private readonly ends = new Map<Place, { readonly from: number; readonly to: number }>();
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
      this.put(place);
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
      this.out.push(...lines.slice(from, to));
      this.expected.push(...headings.filter(({ at }) => at >= from && at < to).map(nameOf));
    }
  }

  private put(place: Place): void {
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
    this.out.push(...step.text.split('\n').map((line) => line + this.eol));
    this.ends.set(place, { from: start, to: this.out.length });
    this.expected.push(...readMarkdownPage(step.text).headings.map(nameOf));
    let end = to;
    while (end > from && isBlank(this.page.lines[end - 1])) {
      end--;
    }
    this.out.push(...this.page.lines.slice(end, to));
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

  /** A code block or a comment that is not closed, or an underline, would turn text of the page into something else. */
  private misread(after: MarkdownPage): readonly Finding[] {
    const names = after.headings.map(nameOf);
    const at = [...names, ''].findIndex((name, i) => name !== (this.expected[i] ?? ''));
    return at < 0 ? [] : [this.finding('breaks_page', this.expected[at] ?? names[at] ?? '')];
  }

  /** What follows a new text must not come to stand below it. */
  private misplaced(after: MarkdownPage): readonly Finding[] {
    return [...this.ends].flatMap(([{ step, heading }, { from, to }]) => {
      const own = after.headings.find(({ at }) => at >= from && at < to);
      const next = after.headings.find(({ at }) => at >= to);
      const isWrong = own !== undefined && (step.place === 'intro' ? own.level !== heading.level : next !== undefined && next.level > own.level);
      return isWrong ? [findingOf('splits_section', step.line, { name: nameOf(own), other: step.page })] : [];
    });
  }

  /** A section that would stand twice below one heading, or word for word at two places. */
  private doubled(after: MarkdownPage): readonly Finding[] {
    const keysOf = (page: MarkdownPage): readonly { readonly key: string; readonly heading: PageHeading }[] =>
      page.headings.flatMap((heading) => {
        const [, ...body] = textIn(page, introRange(page, heading)).split('\n');
        const words = body.join('\n').trim();
        return [{ key: pathOf(heading), heading }, ...(words === '' ? [] : [{ key: `${heading.text}\n${words}`, heading }])];
      });
    const count = (keys: readonly { readonly key: string }[], key: string): number => keys.filter((one) => one.key === key).length;
    const [before, now] = [keysOf(this.page), keysOf(after)];
    const twice = now.filter(({ key }) => count(now, key) > Math.max(1, count(before, key)));
    return [...new Set(twice.map(({ heading }) => nameOf(heading)))].map((name) => this.finding('section_there', name));
  }

  private finding(kind: FindingKind, name: string): Finding {
    const step = (this.places.find((place) => readMarkdownPage(place.step.text).headings.some((heading) => nameOf(heading) === name)) ?? this.places[0])?.step;
    return findingOf(kind, step?.line ?? 1, { name, other: step?.page ?? '' });
  }
}
