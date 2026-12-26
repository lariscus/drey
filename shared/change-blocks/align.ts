/** A pair of indexes: `[before, now]`. */
export type Pair = readonly [number, number];

/** Above this many cells the table of a comparison is not built (a text of 4,000 new blocks beside 4,000 old ones). */
const TABLE_LIMIT = 16_000_000;

/** The longest row of equal keys both lists have in the same order. */
export function equalPairs(a: readonly string[], b: readonly string[]): Pair[] {
  const shorter = Math.min(a.length, b.length);
  let head = 0;
  while (head < shorter && a[head] === b[head]) {
    head++;
  }
  let tail = 0;
  while (tail < shorter - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) {
    tail++;
  }
  const pairs: Pair[] = [];
  for (let i = 0; i < head; i++) {
    pairs.push([i, i]);
  }
  const midA = a.slice(head, a.length - tail);
  const midB = b.slice(head, b.length - tail);
  const middle = bestPairs(midA.length, midB.length, (i, j) => (midA[i] === midB[j] ? 1 : 0));
  pairs.push(...middle.map(([i, j]): Pair => [i + head, j + head]));
  for (let i = tail; i > 0; i--) {
    pairs.push([a.length - i, b.length - i]);
  }
  return pairs;
}

/**
 * The pairs in order with the highest sum of `score`; a score of 0 never pairs. Of equally good rows the one that
 * pairs the earliest of `n` wins, with the earliest of `m`, so the answer is always the same.
 */
export function bestPairs(n: number, m: number, score: (i: number, j: number) => number): Pair[] {
  if (n === 0 || m === 0 || n * m > TABLE_LIMIT) {
    return [];
  }
  const width = m + 1;
  const best = new Float64Array((n + 1) * width);
  const own = new Float32Array(n * m);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const worth = Math.fround(score(i, j));
      own[i * m + j] = worth;
      const paired = worth > 0 ? worth + best[(i + 1) * width + j + 1]! : 0;
      best[i * width + j] = Math.max(paired, best[(i + 1) * width + j]!, best[i * width + j + 1]!);
    }
  }
  const pairs: Pair[] = [];
  let next = 0;
  for (let i = 0; i < n; i++) {
    const here = best[i * width + next]!;
    for (let j = next; j < m && best[i * width + j] === here; j++) {
      const worth = own[i * m + j]!;
      if (worth > 0 && worth + best[(i + 1) * width + j + 1]! === here) {
        pairs.push([i, j]);
        next = j + 1;
        break;
      }
    }
  }
  return pairs;
}

/** The pairs `inner` finds in every run the pairs so far leave open, added to them in order. */
export function fillRuns(pairs: readonly Pair[], n: number, m: number, inner: (a: Span, b: Span) => Pair[]): Pair[] {
  const out: Pair[] = [];
  let a = 0;
  let b = 0;
  for (const [i, j] of [...pairs, [n, m] as const]) {
    if (i > a && j > b) {
      out.push(...inner({ from: a, to: i }, { from: b, to: j }));
    }
    if (i < n || j < m) {
      out.push([i, j]);
    }
    a = i + 1;
    b = j + 1;
  }
  return out;
}

interface Span {
  readonly from: number;
  readonly to: number;
}
