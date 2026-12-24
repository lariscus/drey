import type { HitMark } from './types.js';

const WINDOW = 240;
const LEAD = 60;

/** A text on one line, cut around its first match, with the marks that show in it. */
export interface Snippet {
  readonly text: string;
  readonly marks: readonly HitMark[];
}

/** `marks` lie in `text`, in order; the window opens a little before `first`, or at the start where there is none. */
export function cutSnippet(text: string, marks: readonly HitMark[], first?: HitMark): Snippet {
  const flat = flatten(text);
  const at = first === undefined ? 0 : flat.placeOf(first.from);
  const start = whole(flat.text, Math.max(0, at - LEAD));
  const end = whole(flat.text, Math.min(flat.text.length, start + WINDOW));
  const head = start > 0 ? '…' : '';
  const shift = head.length - start;
  const shown = marks.flatMap((mark) => {
    const from = Math.max(start, flat.placeOf(mark.from));
    const to = Math.min(end, flat.placeOf(mark.to));
    return from < to ? [{ ...mark, from: from + shift, to: to + shift }] : [];
  });
  return { text: `${head}${flat.text.slice(start, end)}${end < flat.text.length ? '…' : ''}`, marks: shown };
}

/** Runs of white space become one space; `placeOf` says where a place of the original went. */
function flatten(text: string): { text: string; placeOf(at: number): number } {
  let flat = '';
  /** Where the original and the flat text go on side by side: [original, flat]. */
  const steps: Array<readonly [number, number]> = [];
  for (const run of text.matchAll(/\S+/g)) {
    if (flat !== '') {
      flat += ' ';
    }
    steps.push([run.index, flat.length]);
    flat += run[0];
  }
  const placeOf = (at: number): number => {
    let low = 0;
    let high = steps.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (steps[middle]![0] <= at) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    const step = steps[low - 1];
    const next = steps[low]?.[1] ?? flat.length;
    return step === undefined ? 0 : Math.min(next, step[1] + at - step[0]);
  };
  return { text: flat, placeOf };
}

/** Not between the halves of one character. */
function whole(text: string, at: number): number {
  const low = text.charCodeAt(at);
  return at > 0 && low >= 0xdc00 && low <= 0xdfff ? at - 1 : at;
}
