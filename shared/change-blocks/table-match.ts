import { bestPairs, equalPairs, fillRuns, type Pair } from './align';
import { cellText, type Table, type TableLine } from './table-lines';
import type { WholeTableReason } from './types';
import type { Likeness } from './words';

/** Two columns with other headers are one renamed column when they share at least this part of their cells. */
const RENAMED = 0.5;
/** Two rows are one changed row from this likeness on. */
const SAME_ROW = 0.5;
/** What the cell that names a row counts, beside 1 for every other cell. */
const KEY_WEIGHT = 2;

/** Which columns and lines of two tables belong together; or why code cannot say. */
export type TableMatch =
  | { readonly columns: readonly Pair[]; readonly lines: readonly Pair[] }
  | { readonly whole: WholeTableReason };

/** How many cells two columns share, whatever their order, of the shorter one: 0 to 1; no body, 0. */
function sharedCells(before: Table, b: number, now: Table, n: number): number {
  const left = new Map<string, number>();
  for (const line of before.lines.slice(2)) {
    const text = cellText(line, b);
    left.set(text, (left.get(text) ?? 0) + 1);
  }
  let shared = 0;
  for (const line of now.lines.slice(2)) {
    const text = cellText(line, n);
    const count = left.get(text) ?? 0;
    if (count > 0) {
      left.set(text, count - 1);
      shared++;
    }
  }
  const rows = Math.min(before.lines.length, now.lines.length) - 2;
  return rows > 0 ? shared / rows : 0;
}

/** Columns by their header first; then, between those, by their place when the cells say it is the same column. */
function matchColumns(before: Table, now: Table): Pair[] {
  const shared = Array.from({ length: before.width }, (_, b) => Array.from({ length: now.width }, (_, n) => sharedCells(before, b, now, n)));
  return bestPairs(before.width, now.width, (b, n) => {
    const share = shared[b]![n]!;
    const header = cellText(before.lines[0]!, b);
    if (header === cellText(now.lines[0]!, n)) {
      return (header === '' ? 100 : 1000) + share;
    }
    return share >= RENAMED ? share : 0;
  });
}

/** The matched cells of a line as one text; `side` picks the column of the pair. */
function rowKey(line: TableLine, columns: readonly Pair[], side: 0 | 1): string {
  return JSON.stringify(columns.map((pair) => cellText(line, pair[side])));
}

/** The first matched columns (one, or two together) whose cells name every row of both tables, each only once. */
function namingColumns(before: Table, now: Table, columns: readonly Pair[]): Pair[] {
  const names = (table: Table, own: readonly Pair[], side: 0 | 1): boolean => {
    const keys = table.lines.slice(2).map((line) => rowKey(line, own, side));
    return new Set(keys).size === keys.length && table.lines.slice(2).every((line) => own.some((pair) => cellText(line, pair[side]) !== ''));
  };
  for (const count of [1, 2]) {
    const own = columns.slice(0, count);
    if (own.length === count && names(before, own, 0) && names(now, own, 1)) {
      return own;
    }
  }
  return [];
}

/** Finds which rows of the body belong together. */
class RowMatch {
  private readonly rowsBefore: readonly TableLine[];
  private readonly rowsNow: readonly TableLine[];
  private readonly naming: readonly Pair[];

  constructor(
    before: Table,
    now: Table,
    private readonly columns: readonly Pair[],
    private readonly likeness: Likeness,
  ) {
    this.rowsBefore = before.lines.slice(2);
    this.rowsNow = now.lines.slice(2);
    this.naming = namingColumns(before, now, columns);
  }

  /** Equal rows first, then rows with the same name, then the likest ones; always in order. */
  pairs(): Pair[] {
    const n = this.rowsBefore.length;
    const m = this.rowsNow.length;
    const equal = equalPairs(
      this.rowsBefore.map((line) => rowKey(line, this.columns, 0)),
      this.rowsNow.map((line) => rowKey(line, this.columns, 1)),
    );
    const named = this.naming.length === 0 ? equal : fillRuns(equal, n, m, (a, b) => this.namedPairs(a, b));
    return fillRuns(named, n, m, (a, b) =>
      bestPairs(a.to - a.from, b.to - b.from, (i, j) => this.score(a.from + i, b.from + j)).map(([i, j]): Pair => [a.from + i, b.from + j]),
    );
  }

  /** How many rows no pair holds stand in both tables all the same: they moved. */
  moved(pairs: readonly Pair[]): number {
    const own = this.naming.length > 0 ? this.naming : this.columns;
    const left = new Map<string, number>();
    const paired = [new Set(pairs.map(([b]) => b)), new Set(pairs.map(([, n]) => n))] as const;
    this.rowsBefore.forEach((line, i) => {
      if (!paired[0].has(i)) {
        const key = rowKey(line, own, 0);
        left.set(key, (left.get(key) ?? 0) + 1);
      }
    });
    return this.rowsNow.filter((line, i) => {
      const key = rowKey(line, own, 1);
      const count = paired[1].has(i) ? 0 : (left.get(key) ?? 0);
      left.set(key, count - 1);
      return count > 0;
    }).length;
  }

  private namedPairs(a: { from: number; to: number }, b: { from: number; to: number }): Pair[] {
    return equalPairs(
      this.rowsBefore.slice(a.from, a.to).map((line) => rowKey(line, this.naming, 0)),
      this.rowsNow.slice(b.from, b.to).map((line) => rowKey(line, this.naming, 1)),
    ).map(([i, j]): Pair => [a.from + i, b.from + j]);
  }

  /** The likeness of the cells, the naming ones weighing more; a cell empty on both sides says nothing. */
  private score(b: number, n: number): number {
    let sum = 0;
    let weights = 0;
    this.columns.forEach(([colBefore, colNow], i) => {
      const was = cellText(this.rowsBefore[b]!, colBefore);
      const is = cellText(this.rowsNow[n]!, colNow);
      if (was !== '' || is !== '') {
        const weight = i < this.naming.length ? KEY_WEIGHT : 1;
        weights += weight;
        sum += weight * this.likeness.of(was, is);
      }
    });
    const score = weights === 0 ? 1 : sum / weights;
    return score >= SAME_ROW ? score : 0;
  }
}

/**
 * Which columns and rows belong together. It does not guess: when fewer than half of the columns or rows are found
 * again (of the table that has fewer), or more than a quarter of the rows moved, the table is one place as a whole.
 */
export function matchTables(before: Table, now: Table, likeness: Likeness): TableMatch {
  const columns = matchColumns(before, now);
  if (columns.length === 0 || columns.length * 2 < Math.min(before.width, now.width)) {
    return { whole: 'columns' };
  }
  const rows = new RowMatch(before, now, columns, likeness);
  const pairs = rows.pairs();
  const count = before.lines.length - 2;
  if (rows.moved(pairs) * 4 > count) {
    return { whole: 'order' };
  }
  if (pairs.length * 2 < Math.min(count, now.lines.length - 2)) {
    return { whole: 'rows' };
  }
  return { columns, lines: [[0, 0], [1, 1], ...pairs.map(([b, n]): Pair => [b + 2, n + 2])] };
}
