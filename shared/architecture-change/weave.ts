import { findingOf, isRefused, type Finding } from './findings';
import { linesOf, MOST_TEXT, readMarkdownPage, textIn, withoutEnd, type MarkdownPage } from './markdown-page';
import { pathKey } from './page-path';
import type { PageStep, PlannedChange } from './planned-change';
import { placesOf, type Place } from './weave-places';
import { WovenPage } from './woven-page';

/** What a path holds: its text, null when there is no such page, or why it could not be read. */
export type PageReading = string | null | { readonly unread: string };
export type ReadPage = (path: string) => PageReading;

export const isUnread = (page: PageReading): page is { readonly unread: string } => page !== null && typeof page !== 'string';

/** The new text of a page, null when the page goes. */
export interface PageText {
  readonly path: string;
  readonly text: string | null;
}

export type Woven<T> = { readonly woven: true; readonly result: T } | { readonly woven: false; readonly findings: readonly Finding[] };

const stopped = (findings: readonly Finding[]): Woven<never> => ({ woven: false, findings });
const done = <T>(result: T): Woven<T> => ({ woven: true, result });

const withLf = (text: string): string => linesOf(text.replace(/^\uFEFF/, '')).map(withoutEnd).join('\n');

/** What became of one page of a change. */
export interface PageResult {
  readonly path: string;
  readonly now: PageReading;
  readonly woven: Woven<string | null>;
}

/**
 * The pages of a confirmed change with its texts in their places, all of them or none. `now` gives a page as it reads
 * now, `confirmed` as it read when the change was confirmed; a preview gives the same twice. It writes nothing.
 */
export function weaveChange(change: PlannedChange, now: ReadPage, confirmed: ReadPage): Woven<readonly PageText[]> {
  if (isRefused(change.findings)) {
    return stopped(change.findings.filter(({ weight }) => weight === 'refused'));
  }
  const pages = weavePages(change.pages, now, confirmed);
  const findings = pages.flatMap(({ woven }) => (woven.woven ? [] : woven.findings));
  return findings.length > 0 ? stopped(findings) : done(pages.flatMap(({ path, woven }) => (woven.woven ? [{ path, text: woven.result }] : [])));
}

/** Each page by itself. Check and weaving both take what stands in the way from here, so neither knows more than the other. */
export function weavePages(steps: readonly PageStep[], now: ReadPage, confirmed: ReadPage): readonly PageResult[] {
  const files = new Map<string, [PageStep, ...PageStep[]]>();
  for (const step of steps) {
    const own = files.get(pathKey(step.page));
    if (own === undefined) {
      files.set(pathKey(step.page), [step]);
    } else {
      own.push(step);
    }
  }
  return [...files.values()].map((own) => {
    const path = own[0].page;
    const other = own.find(({ page }) => page !== path);
    const is = now(path);
    return { path, now: is, woven: other === undefined ? weavePage(own, is, confirmed(path)) : stopped([findingOf('page_spelled', other.line, { name: path, other: other.page })]) };
  });
}

/**
 * One page with its steps carried out. A place is changed only where the page still reads there as it did at
 * confirmation; otherwise nothing is, and the findings name the places that stand in the way. All other lines stay
 * byte for byte. A page that reads as planned already is given back as it is.
 */
function weavePage(steps: readonly [PageStep, ...PageStep[]], now: PageReading, confirmed: PageReading): Woven<string | null> {
  const { page: name, line } = steps[0];
  if (isUnread(now) || isUnread(confirmed)) {
    const reason = [now, confirmed].find(isUnread)?.unread ?? '';
    return stopped([findingOf('page_unread', line, { name, other: reason })]);
  }
  if (Math.max(now?.length ?? 0, confirmed?.length ?? 0) > MOST_TEXT) {
    return stopped([findingOf('page_too_large', line, { name })]);
  }
  const whole = steps.find(({ place }) => place === 'new_page' || place === 'gone_page');
  if (whole !== undefined) {
    return steps.length > 1 ? stopped([findingOf('page_twice', line, { name })]) : weaveWhole(whole, now, confirmed);
  }
  return now === null || confirmed === null ? stopped([findingOf('no_page', line, { name })]) : weaveSections(steps, now, confirmed);
}

function weaveWhole({ page: name, place, text, line }: PageStep, now: string | null, confirmed: string | null): Woven<string | null> {
  if (place === 'new_page') {
    const isDone = now !== null && withLf(now).trimEnd() === text.trimEnd();
    return confirmed === null && (now === null || isDone) ? done(now ?? `${text}\n`) : stopped([findingOf('page_there', line, { name })]);
  }
  if (confirmed === null) {
    return stopped([findingOf('no_page', line, { name })]);
  }
  return now === null || withLf(now) === withLf(confirmed) ? done(null) : stopped([findingOf('page_changed', line, { name })]);
}

function weaveSections(steps: readonly PageStep[], now: string, confirmed: string): Woven<string> {
  const before = readPlaces(steps, confirmed);
  if (before.findings.length > 0) {
    return stopped(before.findings);
  }
  const planned = new WovenPage(before.page, before.places).weave();
  if (!planned.woven || withLf(now) === withLf(confirmed)) {
    return planned.woven ? weaveInto(steps, now) : planned;
  }
  if (withLf(planned.result) === withLf(now)) {
    return done(now);
  }
  const { page, places, findings } = readPlaces(steps, now);
  const placeBefore = new Map(before.places.map((place) => [place.step, place]));
  const changed = places.filter((place) => !isInsertion(place) && textOf(page, place) !== textOf(before.page, placeBefore.get(place.step)));
  const all = [...findings, ...changed.map(({ step }) => findingOf('section_changed', step.line, { name: step.heading, other: step.page }))];
  return all.length > 0 ? stopped(all) : weaveInto(steps, now);
}

const isInsertion = ({ step }: Place): boolean => step.place === 'after' || step.place === 'before';
const textOf = (page: MarkdownPage, place: Place | undefined): string | null => (place === undefined ? null : textIn(page, place));

function readPlaces(steps: readonly PageStep[], text: string): { readonly page: MarkdownPage; readonly places: readonly Place[]; readonly findings: readonly Finding[] } {
  const page = readMarkdownPage(text.replace(/^\uFEFF/, ''));
  return { page, ...placesOf(page, steps) };
}

/** The byte order mark of a file stays in front. */
function weaveInto(steps: readonly PageStep[], text: string): Woven<string> {
  const { page, places } = readPlaces(steps, text);
  const woven = new WovenPage(page, places).weave();
  return woven.woven && text.startsWith('\uFEFF') ? done(`\uFEFF${woven.result}`) : woven;
}
