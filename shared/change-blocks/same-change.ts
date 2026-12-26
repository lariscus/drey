import { withEdits } from './proposed';
import type { TextEdit } from './types';

/**
 * Whether two changes bring the same text to the same place, decided by the texts alone. Blank lines do not count:
 * the same section put in above or below an empty line is the same section.
 */

const WORD = /[\p{L}\p{N}]/u;

/** The lines a reader sees. */
const linesOf = (text: string): string[] => text.split('\n').map((line) => line.trimEnd()).filter((line) => line !== '');

/** Whether both changes, each made alone, leave the same note. */
export function sameChange(note: string, a: readonly TextEdit[], b: readonly TextEdit[]): boolean {
  const [one, other] = [withEdits(note, a), withEdits(note, b)];
  const read = linesOf(one).join('\n');
  // Two that move nothing but blank lines read alike wherever they do it.
  return one === other || (read === linesOf(other).join('\n') && read !== linesOf(note).join('\n'));
}

/**
 * Whether `note` has what the change puts in already, right beside where it would go: made, the text would stand twice.
 * Only a section and prose are told so. A second row, item or line of code that reads the same is often meant.
 */
export function standsAlready(note: string, edits: readonly TextEdit[]): boolean {
  const made = withEdits(note, edits);
  if (made === note) {
    return true;
  }
  return twice(linesOf(note), linesOf(made), saysSomething) || (edits.length === 1 && bringsSentence(note, edits[0]!) && twice([...note], [...made], () => true));
}

/** One word may well stand twice ("very very"); a sentence within a line is there already. */
const bringsSentence = (note: string, { from, insert }: TextEdit): boolean =>
  !insert.includes('\n') && insert.split(/\s+/u).filter((word) => WORD.test(word)).length > 1 && !inCode(note.slice(0, from).split('\n').slice(0, -1));

const FENCE = /^\s*(```|~~~)/;
const inCode = (above: readonly string[]): boolean => above.filter((line) => FENCE.test(line)).length % 2 === 1;

/** What stands in rows, items, quotes and code, and what says nothing. */
const NO_PROSE = /^(\s*([|>]|[-*+]\s|\d+[.)]\s)| {4}|\t|[^\p{L}\p{N}]*$)/u;

/** Whether a heading or a line of prose is among `added`, which comes after `above`. */
const saysSomething = (above: readonly string[], added: readonly string[]): boolean =>
  added.some((line, i) => !NO_PROSE.test(line) && !FENCE.test(line) && !inCode([...above, ...added.slice(0, i)]));

/** Whether `made` is `note` with one run more that repeats what stands before or after it. */
function twice(note: readonly string[], made: readonly string[], counts: (above: readonly string[], added: readonly string[]) => boolean): boolean {
  const size = made.length - note.length;
  let at = 0;
  while (at < note.length && note[at] === made[at]) {
    at++;
  }
  const added = made.slice(at, at + size);
  if (size <= 0 || !sameRun(note, at, made, at + size, note.length - at) || !WORD.test(added.join('')) || !counts(made.slice(0, at), added)) {
    return false;
  }
  return sameRun(made, at - size, added, 0, size) || sameRun(made, at + size, added, 0, size);
}

function sameRun(a: readonly string[], from: number, b: readonly string[], other: number, size: number): boolean {
  if (from < 0 || from + size > a.length) {
    return false;
  }
  for (let i = 0; i < size; i++) {
    if (a[from + i] !== b[other + i]) {
      return false;
    }
  }
  return true;
}
