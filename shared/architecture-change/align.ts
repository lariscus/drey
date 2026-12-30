/** So many neighbours of one list and of the other that belong together; one of both is 0 for what only goes or comes. */
export interface Aligned<T> {
  readonly before: readonly T[];
  readonly after: readonly T[];
}

type Shape = readonly [number, number];
const ONE_EACH: Shape = [1, 1];
/** One became two, or two became one. */
const SPLIT: readonly Shape[] = [[1, 2], [2, 1]];

/**
 * Which of what went became which of what came: the pairs, in their order, that together keep the most. `kept` says how
 * much two of them have in common, 0 where they are no pair. What goes stands before what comes at the same place.
 */
export function align<T>(gone: readonly T[], come: readonly T[], kept: (before: readonly T[], after: readonly T[]) => number, mayJoin = false): readonly Aligned<T>[] {
  const shapes = mayJoin ? [ONE_EACH, ...SPLIT] : [ONE_EACH];
  const best = Array.from({ length: gone.length + 2 }, () => new Float64Array(come.length + 2));
  const taken = gone.map(() => new Array<Shape | null>(come.length).fill(null));
  for (let i = gone.length - 1; i >= 0; i--) {
    for (let j = come.length - 1; j >= 0; j--) {
      best[i]![j] = Math.max(best[i + 1]![j]!, best[i]![j + 1]!);
      for (const [m, n] of shapes) {
        const own = i + m <= gone.length && j + n <= come.length ? kept(gone.slice(i, i + m), come.slice(j, j + n)) : 0;
        const all = own + best[i + m]![j + n]!;
        // Among equals the first ones are a pair, and one each before two of them.
        if (own > 0 && (all > best[i]![j]! || (all === best[i]![j] && taken[i]![j] === null))) {
          best[i]![j] = all;
          taken[i]![j] = [m, n];
        }
      }
    }
  }
  return stepsOf(gone, come, best, taken);
}

function stepsOf<T>(gone: readonly T[], come: readonly T[], best: readonly Float64Array[], taken: readonly (readonly (Shape | null)[])[]): readonly Aligned<T>[] {
  const steps: Aligned<T>[] = [];
  let [i, j, fromGone, fromCome] = [0, 0, 0, 0];
  const settle = (): void => {
    steps.push(...gone.slice(fromGone, i).map((one) => ({ before: [one], after: [] })), ...come.slice(fromCome, j).map((one) => ({ before: [], after: [one] })));
  };
  while (i < gone.length && j < come.length) {
    const shape = taken[i]![j]!;
    if (shape !== null) {
      settle();
      const [m, n] = shape;
      steps.push({ before: gone.slice(i, i + m), after: come.slice(j, j + n) });
      [i, j] = [i + m, j + n];
      [fromGone, fromCome] = [i, j];
    } else if (best[i + 1]![j]! >= best[i]![j + 1]!) {
      i++;
    } else {
      j++;
    }
  }
  [i, j] = [gone.length, come.length];
  settle();
  return steps;
}
