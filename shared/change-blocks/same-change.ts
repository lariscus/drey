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
  return one === other || linesOf(one).join('\n') === linesOf(other).join('\n');
}

/** Whether `note` has what the change puts in already, right beside where it would go: made, the text would stand twice. */
export function standsAlready(note: string, edits: readonly TextEdit[]): boolean {
  const made = withEdits(note, edits);
  if (made === note) {
    return true;
  }
  // One word may well stand twice ("very very"); a sentence or a line is there already.
  const sentence = edits.length === 1 && edits[0]!.insert.trim().split(/\s+/u).filter((word) => WORD.test(word)).length > 1;
  return twice(linesOf(note), linesOf(made)) || (sentence && twice([...note], [...made]));
}

/** Whether `made` is `note` with one run more that repeats what stands before or after it. */
function twice(note: readonly string[], made: readonly string[]): boolean {
  const size = made.length - note.length;
  let at = 0;
  while (at < note.length && note[at] === made[at]) {
    at++;
  }
  const added = made.slice(at, at + size);
  if (size <= 0 || !sameRun(note, at, made, at + size, note.length - at) || !WORD.test(added.join(''))) {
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
