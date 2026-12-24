import { findingOf, type Finding } from './findings';
import { headingsAt, introRange, nameOf, readMarkdownPage, sectionRange, type LineRange, type MarkdownPage, type PageHeading } from './markdown-page';
import type { PageStep } from './planned-change';

/** The lines of a page a step takes away, none for a new section, and what the step puts there. */
export interface Place extends LineRange {
  readonly step: PageStep;
  /** The heading the step names, as the page has it. */
  readonly heading: PageHeading;
}

/** Where each step finds its place on a page, in the order of the page. */
export function placesOf(page: MarkdownPage, steps: readonly PageStep[]): { readonly places: readonly Place[]; readonly findings: readonly Finding[] } {
  const findings: Finding[] = [];
  const places = steps.flatMap((step) => {
    const [heading, second] = headingsAt(page, step.heading);
    if (heading === undefined || second !== undefined) {
      findings.push(findingOf(heading === undefined ? 'no_section' : 'section_twice', step.line, { name: step.heading, other: step.page }));
      return [];
    }
    return [{ step, heading, ...rangeOf(page, step, heading) }];
  });
  return { places: places.sort((a, b) => a.from - b.from || a.to - b.to), findings };
}

function rangeOf(page: MarkdownPage, { place }: PageStep, heading: PageHeading): LineRange {
  const whole = sectionRange(page, heading);
  switch (place) {
    case 'intro':
      return introRange(page, heading);
    case 'after':
      return { from: whole.to, to: whole.to };
    case 'before':
      return { from: whole.from, to: whole.from };
    default:
      return whole;
  }
}

/** A section said to go inside one that is written anew: it says that the new text leaves it out on purpose. */
export const isWithin = (inner: Place, outer: Place): boolean => inner.step.place === 'gone' && outer.step.place === 'section' && inner.from > outer.from && inner.to <= outer.to;

/** Steps that would change the same lines. */
export function overlaps(places: readonly Place[]): readonly Finding[] {
  return places.flatMap((place, i) => {
    const other = places.slice(0, i).find((before) => isTouching(before, place) && !isWithin(place, before));
    return other === undefined ? [] : [findingOf('overlap', place.step.line, { name: place.step.heading, other: place.step.page })];
  });
}

const isTouching = (a: LineRange, b: LineRange): boolean => (b.from === b.to ? a.from < b.from && b.from < a.to : b.from < a.to && a.from < b.to);

/** Headings below a section that its new text does not have, and that no step says are to go. */
export function droppedHeadings(page: MarkdownPage, places: readonly Place[]): readonly Finding[] {
  return places
    .filter(({ step }) => step.place === 'section')
    .flatMap((place) => {
      const { step } = place;
      const gone = places.filter((one) => isWithin(one, place));
      const isGone = ({ at }: PageHeading): boolean => gone.some(({ from, to }) => from <= at && at < to);
      const left = readMarkdownPage(step.text).headings.slice(1).map(({ text }) => text);
      const dropped = page.headings
        .filter((heading) => heading.at > place.from && heading.at < place.to && !isGone(heading))
        .filter(({ text }) => {
          const at = left.indexOf(text);
          left.splice(at, at < 0 ? 0 : 1);
          return at < 0;
        });
      return [
        ...dropped.map((heading) => findingOf('drops_heading', step.line, { name: nameOf(heading), other: `"${step.heading}" on ${step.page}` })),
        ...gone.filter(({ heading }) => left.includes(heading.text)).map((one) => findingOf('gone_still_there', one.step.line, { name: one.step.heading, other: one.step.page })),
      ];
    });
}
