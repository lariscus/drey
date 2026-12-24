export type Paired<T> = { readonly fate: 'same'; readonly before: T; readonly after: T } | { readonly fate: 'gone'; readonly before: T } | { readonly fate: 'new'; readonly after: T };

/** The longest common subsequence of two lists as one list: what stays, and before it what goes and what comes. */
export function compare<T>(before: readonly T[], after: readonly T[], keyOf: (one: T) => string): readonly Paired<T>[] {
  const a = before.map(keyOf);
  const b = after.map(keyOf);
  const longest = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      longest[i]![j] = a[i] === b[j] ? longest[i + 1]![j + 1]! + 1 : Math.max(longest[i + 1]![j]!, longest[i]![j + 1]!);
    }
  }
  const found: Paired<T>[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      found.push({ fate: 'same', before: before[i++]!, after: after[j++]! });
    } else if (j >= b.length || (i < a.length && longest[i + 1]![j]! >= longest[i]![j + 1]!)) {
      found.push({ fate: 'gone', before: before[i++]! });
    } else {
      found.push({ fate: 'new', after: after[j++]! });
    }
  }
  return found;
}
