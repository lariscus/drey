import { compileSearchPattern } from '../search-pattern.js';
import { inHitOrder } from '../section-search-page.js';
import { foldText } from './fold.js';
import { patternPlaces, withoutOverlaps, Words, type FoundAs, type Span, type WordPlace } from './occurrences.js';
import { cutSnippet } from './snippet.js';
import type { HitMark, SearchableSection, TagSearchHit, TagSearchQuery } from './types.js';
import { unquotedWords } from './word-forms.js';

/** The marks of one section, in its original text. The marks without a `kind` are what Replace changes. */
export interface SectionMarks {
  readonly heading: readonly HitMark[];
  readonly text: readonly HitMark[];
}

/**
 * A query made ready for many sections. `matches` says whether one is a hit; `marks` says where; `hit` shapes it for a
 * list. What is found, what is marked and what Replace changes come from the same places, so they cannot differ.
 */
export interface SectionMatcher {
  matches(section: SearchableSection): boolean;
  /** Null for no hit; `form` where a word stands only in another form. */
  foundAs(section: SearchableSection): FoundAs | null;
  marks(section: SearchableSection): SectionMarks;
  hit(section: SearchableSection): Omit<TagSearchHit, 'text'>;
}

/** The text half of a query. */
interface TextFinder {
  foundIn(section: SearchableSection): FoundAs | null;
  /** The places in one line, or in a text of several. */
  placesIn(text: string): readonly WordPlace[];
  /** Places that run over a line's end, where no line has one of its own. */
  acrossLines?(section: SearchableSection): readonly Span[];
}

const headingOf = (section: SearchableSection): string => section.matchHeading ?? section.heading;
const hayOf = (section: SearchableSection): string => `${headingOf(section)}\n${section.text}`;

/** Why a query's pattern cannot be used, or null. */
export function patternError(query: TagSearchQuery): string | null {
  if (query.match?.regex !== true || query.text.trim() === '') {
    return null;
  }
  const pattern = compileSearchPattern(query.text.trim(), {});
  return pattern.ok ? null : pattern.error;
}

/** Null when the query looks for nothing or its pattern cannot be used (`patternError` says why). */
export function compileSectionMatcher(query: TagSearchQuery): SectionMatcher | null {
  const tags = [...new Set(query.tags.map((tag) => tag.trim().toLowerCase().replace(/^#/, '')).filter((tag) => tag !== ''))];
  const finder = textFinder(query);
  if (finder === 'broken' || (finder === null && tags.length === 0)) {
    return null;
  }
  const tagPattern = tags.length === 0 ? null : new RegExp(tags.map((tag) => `#${escapeRegex(tag)}(?![\\p{L}\\p{N}_-])`).join('|'), 'giu');
  const marksIn = (text: string, kind?: HitMark['kind']): HitMark[] => {
    const words = (finder?.placesIn(text) ?? []).map(({ from, to, form }): HitMark => {
      const as = kind ?? (form === true ? 'form' : undefined);
      return as === undefined ? { from, to } : { from, to, kind: as };
    });
    const named = tagPattern === null ? [] : patternPlaces(tagPattern, text).map((place): HitMark => ({ ...place, kind: 'tag' }));
    // A word that Replace changes goes before the tag it stands in.
    return withoutOverlaps([...words, ...named.filter((tag) => !words.some((word) => word.from < tag.to && tag.from < word.to))]);
  };
  const marks = (section: SearchableSection): SectionMarks => {
    const heading = marksIn(headingOf(section), section.namedByFile === true ? 'name' : undefined);
    const text = marksIn(section.text);
    const across = [...heading, ...text].some((mark) => mark.kind !== 'tag') ? [] : (finder?.acrossLines?.(section) ?? []);
    return { heading, text: across.length === 0 ? text : across.map((place): HitMark => ({ ...place, kind: 'lines' })) };
  };
  const foundAs = (section: SearchableSection): FoundAs | null => (!carriesTags(section, tags) ? null : finder === null ? 'typed' : finder.foundIn(section));
  return {
    matches: (section) => foundAs(section) !== null,
    foundAs,
    marks,
    hit: (section) => ({ ...shape(section, marks(section)), ...(foundAs(section) === 'form' ? { form: true as const } : {}) }),
  };
}

function textFinder(query: TagSearchQuery): TextFinder | 'broken' | null {
  const caseSensitive = query.match?.caseSensitive === true;
  const text = query.text.trim();
  if (query.match?.regex !== true) {
    const forms = query.match?.forms === true ? unquotedWords(text) : [];
    const words = new Words(text, { caseSensitive, wholeWord: query.match?.wholeWord === true, forms });
    return words.none
      ? null
      : { foundIn: (section) => words.foundIn(() => hayOf(section), section.foldedHay), placesIn: (line) => words.placesIn(line) };
  }
  if (text === '') {
    return null;
  }
  const pattern = compileSearchPattern(text, { caseSensitive, global: true });
  return pattern.ok ? patternFinder(pattern.regex) : 'broken';
}

/** A pattern is tried on each line, for that is what Replace changes; then once on the whole section. */
function patternFinder(pattern: RegExp): TextFinder {
  const placesIn = (text: string): Span[] => {
    const places: Span[] = [];
    let start = 0;
    for (const line of text.split('\n')) {
      places.push(...patternPlaces(pattern, line).map(({ from, to }) => ({ from: start + from, to: start + to })));
      start += line.length + 1;
    }
    return places;
  };
  const acrossLines = (section: SearchableSection): Span[] => {
    const start = headingOf(section).length + 1;
    return patternPlaces(pattern, hayOf(section)).flatMap(({ from, to }) => (to <= start ? [] : [{ from: Math.max(0, from - start), to: to - start }]));
  };
  return {
    foundIn: (section) =>
      [headingOf(section), ...section.text.split('\n')].some((line) => patternPlaces(pattern, line).length > 0) || acrossLines(section).length > 0 ? 'typed' : null,
    placesIn,
    acrossLines,
  };
}

/** A tag matches itself and the tags nested in it: `#project` is also found by `#project/frontend`. */
function carriesTags(section: SearchableSection, tags: readonly string[]): boolean {
  if (tags.length === 0) {
    return true;
  }
  const own = new Set(section.tags.map((tag) => tag.toLowerCase()));
  return tags.every((tag) => tagSetMatches(own, tag));
}

function shape(section: SearchableSection, { heading, text }: SectionMarks): Omit<TagSearchHit, 'text'> {
  // A word as it was typed goes before another form of one, and both before a tag.
  const first = text.find(({ kind }) => kind !== 'tag' && kind !== 'form') ?? (heading.length > 0 ? undefined : (text.find(({ kind }) => kind !== 'tag') ?? text[0]));
  const snippet = cutSnippet(section.text, text, first ?? text[0]);
  return {
    path: section.path,
    heading: section.heading,
    line: section.line,
    matchLine: first === undefined ? section.line : lineOf(section, first.from),
    snippet: snippet.text,
    ...(snippet.marks.length > 0 ? { marks: snippet.marks } : {}),
    ...(heading.length > 0 ? { headingMarks: heading } : {}),
  };
}

function lineOf(section: SearchableSection, at: number): number {
  return (section.textLine ?? section.line + 1) + section.text.slice(0, at).split('\n').length - 1;
}

export function runTagSearch(sections: readonly SearchableSection[], query: TagSearchQuery): TagSearchHit[] {
  const matcher = compileSectionMatcher(query);
  return matcher === null
    ? []
    : inHitOrder(sections.filter((section) => matcher.matches(section)).map((section) => ({ ...matcher.hit(section), text: section.text })));
}

/** What the index keeps of a section, so that a query does not fold the whole workspace again. */
export function foldedHayOf(section: SearchableSection): string {
  return foldText(hayOf(section));
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Whether a tag set satisfies a single query tag: `wanted` is present exactly, or a `wanted/…` nested tag is. `tags` is
 * expected to be lower-cased already.
 */
export function tagSetMatches(tags: ReadonlySet<string>, wanted: string): boolean {
  return tags.has(wanted) || [...tags].some((tag) => tag.startsWith(`${wanted}/`));
}
