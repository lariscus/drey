/** Words as the memory compares them: no case, no accents, room for a slip in a longer one. Pure. */
import { foldText } from '../../../../../shared/section-search/fold';

export const wordsIn = (text: string): readonly string[] => foldText(text).split(/[^\p{L}\p{N}]+/u).filter((word) => word !== '');

/** Letters that may differ in a word of this length: none in a short one or a number. */
const slipsIn = (word: string): number => (/\d/.test(word) || word.length < 4 ? 0 : word.length < 8 ? 1 : 2);

/** Whether two words are the same but for a slip: a letter missing, too many, wrong, or two changed over. */
export function alike(a: string, b: string): boolean {
  if (a === b) {
    return true;
  }
  const slips = Math.min(slipsIn(a), slipsIn(b));
  return slips > 0 && Math.abs(a.length - b.length) <= slips && distance(a, b) <= slips;
}

function distance(a: string, b: string): number {
  let before: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_none, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1;
      const swapped = i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1];
      row.push(Math.min(last[j]! + 1, row[j - 1]! + 1, last[j - 1]! + same, swapped ? before[j - 2]! + 1 : Infinity));
    }
    [before, last] = [last, row];
  }
  return last[b.length]!;
}
