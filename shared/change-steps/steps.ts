/**
 * The steps of a note: one per request that changed it, each with the text before and the text it left. From them and
 * the text of now the program works out what is marked, and what Undo writes. Nothing here comes from a model.
 */
import { placesBetween, type ChangedPlace } from '../change-blocks';
import { lostLines, placeTakenBack, stretchOf } from './one-place';
import { takeBack, type ChangeTexts, type Clash, type ClashAnswer } from './take-back';

export interface ChangeStep extends ChangeTexts {
  readonly id: string;
  /** The request that wrote: its later writes to the same note belong to the same step. */
  readonly request: string;
  /** Who wrote, as the local versions name it. */
  readonly origin: string;
  /** When the step's first and last write were made. */
  readonly at: number;
  readonly lastAt: number;
}

export interface StepWrite extends ChangeTexts {
  readonly request: string;
  readonly origin: string;
  readonly at: number;
}

/** A program without requests writes again and again: what comes within this time is one step. */
export const SAME_STEP_MS = 10 * 60 * 1000;
/** More open steps than this no one looks at one by one: then the two oldest become one. */
export const MAX_STEPS = 20;

/** Consecutive steps, by the ids of the first and the last. */
export interface StepRange {
  readonly first: string;
  readonly last: string;
}

/** The steps after one more write: it joins the last step of its request, or is a step of its own. */
export function withWrite(steps: readonly ChangeStep[], write: StepWrite, newId: () => string): readonly ChangeStep[] {
  const last = steps[steps.length - 1];
  if (last !== undefined && last.request === write.request && write.at - last.lastAt < SAME_STEP_MS) {
    // What he typed between the two writes goes into the step's text before, so it is never taken for the change.
    const before = takeBack(write.before, last);
    if (before.clashes.length === 0) {
      return [...steps.slice(0, -1), { ...last, before: before.text, after: write.after, lastAt: write.at }];
    }
  }
  const { request, origin, at, before, after } = write;
  return folded([...steps, { id: newId(), request, origin, at, lastAt: at, before, after }], newId);
}

/** At most {@link MAX_STEPS}. The oldest are taken together, so the text before the first of them is never lost; what is two requests now is found by neither's id. */
function folded(steps: readonly ChangeStep[], newId: () => string): readonly ChangeStep[] {
  const [first, second, ...rest] = steps;
  if (steps.length <= MAX_STEPS || first === undefined || second === undefined) {
    return steps;
  }
  const both = changeOf(steps, { first: first.id, last: second.id })!;
  return folded([{ ...second, ...both, id: newId(), at: first.at }, ...rest], newId);
}

/** The steps of a range as one change; null when an end of it is gone. */
export function changeOf(steps: readonly ChangeStep[], range: StepRange): ChangeTexts | null {
  const [from, to] = [steps.findIndex((step) => step.id === range.first), steps.findIndex((step) => step.id === range.last)];
  if (from < 0 || to < from) {
    return null;
  }
  let { before } = steps[to]!;
  for (const step of steps.slice(from, to).reverse()) {
    // Where he wrote over an earlier step, his words stay in the text before.
    before = takeBack(before, step).text;
  }
  return { before, after: steps[to]!.after };
}

/** What the bar and the drawing work with: the text before with his own typing in it, and the places that differ. */
export interface ShownChange {
  readonly before: string;
  /** What a reader sees of it: a change of blank lines or padding is no place. */
  readonly places: readonly ChangedPlace[];
}

export function shownChange(change: ChangeTexts, now: string): ShownChange {
  const before = takeBack(now, change, () => 'before').text;
  return { before, places: before === now ? [] : placesBetween(before, now).filter((place) => !place.quiet) };
}

/** The newest step that still shows something, with every step from the first to it that does; null: nothing to show. */
export function openRange(steps: readonly ChangeStep[], now: string): { readonly last: ChangeStep; readonly first: ChangeStep } | null {
  const shows = (step: ChangeStep): boolean => shownChange(step, now).places.length > 0;
  const last = [...steps].reverse().find(shows);
  return last === undefined ? null : { first: steps.find(shows)!, last };
}

export type UndoPlan =
  | { readonly kind: 'write'; readonly text: string }
  /** He wrote in the same places: both texts are shown and he decides, one answer per clash in this order. */
  | { readonly kind: 'ask'; readonly clashes: readonly Clash[] }
  /** The step or the place is not there any more. */
  | { readonly kind: 'gone' };

/** What taking back a whole range writes; `answers` settles the clashes it asked about. */
export function undoWhole(now: string, change: ChangeTexts, answers?: readonly ClashAnswer[]): UndoPlan {
  const back = takeBack(now, change, (index) => answers?.[index] ?? 'now');
  if (back.clashes.length > 0 && answers?.length !== back.clashes.length) {
    return { kind: 'ask', clashes: back.clashes };
  }
  return { kind: 'write', text: back.text };
}

/** What taking back one place writes; he is asked where he wrote in it, and where a line would go that the change did not bring. */
export function undoPlace(now: string, change: ChangeTexts, placeId: string, answers?: readonly ClashAnswer[]): UndoPlan {
  const { before, places } = shownChange(change, now);
  const place = places.find((one) => one.id === placeId);
  const texts = { before, after: change.after, now };
  const text = place === undefined ? null : placeTakenBack(texts, placeId);
  if (place === undefined || text === null) {
    return { kind: 'gone' };
  }
  const touched = takeBack(now, change).clashes.some((clash) => place.from < clash.to && place.to > clash.from || (place.from === place.to && place.from >= clash.from && place.from <= clash.to));
  if (!touched && lostLines(texts, text).length === 0) {
    return { kind: 'write', text };
  }
  if (answers === undefined || answers.length !== 1) {
    return { kind: 'ask', clashes: [stretchOf(now, text)] };
  }
  return { kind: 'write', text: answers[0] === 'before' ? text : now };
}
