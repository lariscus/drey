export type Paired<T> = { readonly fate: 'same'; readonly before: T; readonly after: T } | { readonly fate: 'gone'; readonly before: T } | { readonly fate: 'new'; readonly after: T };

/** Two lists with more pairs than this are not compared one by one: time and memory grow with the pairs. */
const MOST_PAIRS = 10_000_000;

/**
 * The longest common subsequence of two lists as one list: what stays, and before it what goes and what comes. Of lists
 * that are too long only the common beginning and end stay; everything between them goes and comes.
 */
export function compare<T>(before: readonly T[], after: readonly T[], keyOf: (one: T) => string): readonly Paired<T>[] {
  const a = before.map(keyOf);
  const b = after.map(keyOf);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) {
    start++;
  }
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) {
    end++;
  }
  const found: Paired<T>[] = [];
  const stay = (i: number, j: number): unknown => found.push({ fate: 'same', before: before[i]!, after: after[j]! });
  for (let i = 0; i < start; i++) {
    stay(i, i);
  }
  for (const [i, j] of stepsOf(a.slice(start, a.length - end), b.slice(start, b.length - end))) {
    if (i !== null && j !== null) {
      stay(start + i, start + j);
    } else if (i !== null) {
      found.push({ fate: 'gone', before: before[start + i]! });
    } else if (j !== null) {
      found.push({ fate: 'new', after: after[start + j]! });
    }
  }
  for (let left = end; left > 0; left--) {
    stay(a.length - left, b.length - left);
  }
  return found;
}

type Step = readonly [number | null, number | null];

function stepsOf(a: readonly string[], b: readonly string[]): readonly Step[] {
  if (a.length * b.length > MOST_PAIRS) {
    return [...a.map((_, i): Step => [i, null]), ...b.map((_, j): Step => [null, j])];
  }
  const longest = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      longest[i]![j] = a[i] === b[j] ? longest[i + 1]![j + 1]! + 1 : Math.max(longest[i + 1]![j]!, longest[i]![j + 1]!);
    }
  }
  const steps: Step[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      steps.push([i++, j++]);
    } else if (j >= b.length || (i < a.length && longest[i + 1]![j]! >= longest[i]![j + 1]!)) {
      steps.push([i++, null]);
    } else {
      steps.push([null, j++]);
    }
  }
  return steps;
}
