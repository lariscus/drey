/**
 * Where an open change's places stand in a note's text (D-280): the one rule both the editor
 * (Accept, the cards) and the store (which open change a new call meets) use. Context, not coordinates: every place
 * records the text around it on its own line (`x_drey_before` / `x_drey_after`, {@link contextOf}). A place is found
 *
 * 1. where the editor carried it since it was last found, if its `selected_text` stands there (the caller hands a
 *    carried position only to the place it was carried for — `carriedFor` in the renderer);
 * 2. else at its recorded line and columns, if its `selected_text` stands there and — when it has a recorded
 *    context — the context there is the recorded one (stale coordinates can hold the same words by chance); a
 *    place without one (written before) only while its `selected_text` occurs once in the note;
 * 3. else, when it has a recorded context, at the one occurrence of its `selected_text` whose context before AND
 *    after is exactly the recorded one; none or more than one, and it is not found.
 *
 * No line test, no column test, no "unique in the note" test: the same words elsewhere never take a change, and a
 * word that occurs twice is found again after lines moved. A place without a recorded context (written before) is
 * found by 1 and 2 only. A change is found only when every place is, in the order they were recorded and acting on
 * disjoint text; else it cannot be placed. An insertion is found by its anchor text under the same rule. Pure.
 */
import type { ChangePlace } from './mrsf-types';
import { lineAt, lineStarts, rangeOf } from './text-positions';

/** `[from, to)` of a note's text. */
export interface Span {
  readonly from: number;
  readonly to: number;
}

/** A position the editor holds for a place; `from`/`to` are absent where it holds none. */
export interface HeldSpan {
  readonly from?: number;
  readonly to?: number;
  /** The place it was found for ({@link placeKey}); a position is handed only to that place. */
  readonly of?: string;
}

/** Who a place is: its text, new text, kind, recorded line fields and recorded context. */
export function placeKey(place: ChangePlace): string {
  const { selected_text, proposed, insertAfter, line, end_line, start_column, end_column, before, after } = place;
  return JSON.stringify([selected_text, proposed, insertAfter, line, end_line, start_column, end_column, before, after]);
}

/**
 * The held positions handed to `places`: each to the place it was found for, matched by {@link placeKey}, each used
 * at most once. A position for no place of the change (one taken back or recorded anew since, or one without `of`)
 * is dropped: a position never passes to whatever place now stands at its index.
 */
export function heldFor<T extends HeldSpan>(places: readonly ChangePlace[], held: readonly (T | undefined)[] | undefined): (T | undefined)[] | undefined {
  if (held === undefined) {
    return undefined;
  }
  const left = [...held];
  return places.map((place) => {
    const key = placeKey(place);
    const i = left.findIndex((one) => one?.of === key);
    if (i === -1) {
      return undefined;
    }
    const one = left[i];
    left[i] = undefined;
    return one;
  });
}

/** The text around a place on its own line. */
export interface PlaceContext {
  readonly before: string;
  readonly after: string;
}

/** How much context a place records on each side. */
const REACH = 32;

/** Where a place acts: the replaced passage, or the point an insertion goes. */
export const actsOn = (place: { from: number; to: number; insertAfter: boolean }): readonly [number, number] =>
  place.insertAfter ? [place.to, place.to] : [place.from, place.to];

/** The nearest non-blank line from `line` on in direction `step`, trimmed and cut to {@link REACH} at its near end. */
function neighbour(text: string, starts: readonly number[], line: number, step: -1 | 1): string {
  for (let at = line + step; at >= 1 && at <= starts.length; at += step) {
    const end = at < starts.length ? starts[at]! - 1 : text.length;
    const content = text.slice(starts[at - 1]!, end).trim();
    if (content !== '') {
      return step < 0 ? content.slice(-REACH) : content.slice(0, REACH);
    }
  }
  return '';
}

/**
 * The context of `[from, to)`: up to 32 characters before it on its first line and after it on its last line. A
 * passage that is a whole line (nothing on either side) takes the previous and the next non-blank line instead,
 * trimmed, up to 32 characters each, with the line break toward the passage (`before` ends in `\n`, `after` starts
 * with one): a context within a line never holds a line break, so only a whole line matches a whole line's context.
 * An insertion's passage ends at its insert point, so `after` is what follows it.
 */
export function contextOf(text: string, from: number, to: number, starts: readonly number[] = lineStarts(text)): PlaceContext {
  const first = lineAt(starts, from);
  const last = lineAt(starts, to);
  const lineEnd = last < starts.length ? starts[last]! - 1 : text.length;
  const before = text.slice(Math.max(starts[first - 1]!, from - REACH), from);
  const after = text.slice(to, Math.max(to, Math.min(lineEnd, to + REACH)));
  if (before !== '' || after !== '') {
    return { before, after };
  }
  return { before: `${neighbour(text, starts, first, -1)}\n`, after: `\n${neighbour(text, starts, last, 1)}` };
}

/** Whether a place's text stands at `span`: its `selected_text` word for word; without one, only a point (nothing replaced). */
export function standsAt(place: ChangePlace, span: HeldSpan | null | undefined, text: string): span is Span {
  if (span?.from === undefined || span.to === undefined) {
    return false;
  }
  const selected = place.selected_text ?? '';
  return selected === '' ? span.from === span.to : text.slice(span.from, span.to) === selected;
}

const hasContext = (place: ChangePlace): boolean => place.before !== undefined && place.after !== undefined;

/** Whether the context at `span` is the place's recorded one. */
function contextAt(place: ChangePlace, span: Span, text: string, starts: readonly number[]): boolean {
  const now = contextOf(text, span.from, span.to, starts);
  return now.before === place.before && now.after === place.after;
}

/** Whether a place's `selected_text` occurs once in `text` (a place without one: a point, nothing to confuse). */
function occursOnce(place: ChangePlace, text: string): boolean {
  const selected = place.selected_text ?? '';
  const at = text.indexOf(selected);
  return selected === '' || (at !== -1 && text.indexOf(selected, at + 1) === -1);
}

/** The one occurrence of a place's `selected_text` whose context is the recorded one; `null` for none or several. */
function byContext(place: ChangePlace, text: string, starts: readonly number[]): Span | null {
  const selected = place.selected_text ?? '';
  if (selected === '' || !hasContext(place)) {
    return null;
  }
  let found: Span | null = null;
  for (let at = text.indexOf(selected); at !== -1; at = text.indexOf(selected, at + 1)) {
    const span = { from: at, to: at + selected.length };
    if (contextAt(place, span, text, starts)) {
      if (found !== null) {
        return null;
      }
      found = span;
    }
  }
  return found;
}

/**
 * Whether the places of a change stand at `at` in their recorded order — each starting no earlier than the one
 * before — and act on disjoint text (an insertion at its point, so an insertion after a line and a change inside
 * that line do not meet).
 */
export function inRecordedOrder(places: readonly ChangePlace[], at: readonly Span[]): boolean {
  if (at.some((span, i) => i > 0 && span.from < at[i - 1]!.from)) {
    return false;
  }
  const spans = places.map((place, i) => actsOn({ ...at[i]!, insertAfter: place.insertAfter })).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return spans.every((span, i) => i === 0 || span[0] >= spans[i - 1]![1]);
}

/**
 * D-285: a place's recorded line and columns, only while they still read its `selected_text` or its recorded context
 * stands around them (the owner rewrote the words in place); lines added above make them read other text: none.
 */
export function recordedNear(place: ChangePlace, text: string, starts: readonly number[]): Span | undefined {
  const recorded = rangeOf(text, place, starts);
  if (recorded === null) {
    return undefined;
  }
  return standsAt(place, recorded, text) || (hasContext(place) && contextAt(place, recorded, text, starts)) ? recorded : undefined;
}

/** Where one place stands by steps 1-3 above, or `null`. */
function locateOne(place: ChangePlace, text: string, held: HeldSpan | undefined, starts: readonly number[]): Span | null {
  if (standsAt(place, held, text)) {
    return { from: held.from, to: held.to };
  }
  const recorded = rangeOf(text, place, starts);
  if (standsAt(place, recorded, text) && (hasContext(place) ? contextAt(place, recorded, text, starts) : occursOnce(place, text))) {
    return recorded;
  }
  return byContext(place, text, starts);
}

/**
 * Where every place of a change stands in `text` by the rule above, or `null` when the change cannot be placed.
 * `carried`: where the editor holds each place now; `starts`: `text`'s line table, when the caller has one.
 */
export function locatePlaces(
  places: readonly ChangePlace[],
  text: string,
  carried?: readonly (HeldSpan | undefined)[],
  starts?: readonly number[],
): Span[] | null {
  if (places.length === 0) {
    return null;
  }
  const lines = starts ?? lineStarts(text);
  const at: Span[] = [];
  for (const [i, place] of places.entries()) {
    const found = locateOne(place, text, carried?.[i], lines);
    if (found === null) {
      return null;
    }
    at.push(found);
  }
  return inRecordedOrder(places, at) ? at : null;
}
