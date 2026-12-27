import { foldText, foldWithPositions } from '../section-search/index.js';

/** Search in the text of one line, the same for the window and for its worker. */

export interface FindQuery {
  readonly term: string;
  readonly caseSensitive: boolean;
  readonly regex: boolean;
  readonly wholeWord: boolean;
}

/** Where a hit begins in the text, and how long it is. */
export type Span = readonly [start: number, length: number];

/** After so many hits the search lets others work: a single letter in a very long line has millions. */
const HITS_A_STEP = 2000;
const BETWEEN_WORDS = ' ~!@#$%^&*()+`-=[]{}|\\;:"\',./<>?';

/** Null for a pattern that is not valid. A plain term becomes a pattern that cannot take long. */
export function patternOf({ term, caseSensitive, regex }: FindQuery): RegExp | null {
  try {
    return new RegExp(regex ? term : term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), caseSensitive ? 'g' : 'gi');
  } catch {
    return null;
  }
}

function standsAlone(text: string, start: number, end: number): boolean {
  return (start === 0 || BETWEEN_WORDS.includes(text.charAt(start - 1))) && (end === text.length || BETWEEN_WORDS.includes(text.charAt(end)));
}

/** The last `most` hits in `text`, in their order. Goes once over the text; stops now and then for its caller. */
export function* spansIn(text: string, query: FindQuery, most: number): Generator<undefined, Span[]> {
  // A plain term is found as Search finds it, accents aside; an expression is taken as written.
  const folded = query.regex ? null : foldWithPositions(text, query.caseSensitive);
  const hay = folded?.text ?? text;
  const pattern = patternOf(folded === null ? query : { ...query, term: foldText(query.term, query.caseSensitive) });
  let spans: Span[] = [];
  let seen = 0;
  for (let match = pattern?.exec(hay) ?? null; pattern !== null && match !== null; match = pattern.exec(hay)) {
    const { index } = match;
    const { length } = match[0];
    if (length === 0) {
      pattern.lastIndex += 1;
    } else if (!query.wholeWord || standsAlone(hay, index, index + length)) {
      const [from, to] = folded?.original(index, index + length) ?? [index, index + length];
      spans.push([from, to - from]);
    }
    if (++seen % HITS_A_STEP === 0) {
      spans = spans.slice(-most);
      yield;
    }
  }
  return spans.slice(-most);
}

/** `spansIn` in one go, for a caller nobody waits for. */
export function allSpansIn(text: string, query: FindQuery, most: number): Span[] {
  const steps = spansIn(text, query, most);
  let step = steps.next();
  while (step.done !== true) {
    step = steps.next();
  }
  return step.value;
}
