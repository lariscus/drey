import type { Pair } from './align';
import type { Draft } from './draft';
import { alignmentOf, cellText, type Table, type TableLine } from './table-lines';
import type { TextEdit } from './types';

/** Two tables whose columns and lines are matched. */
export interface MatchedTables {
  readonly before: Table;
  readonly now: Table;
  readonly columns: readonly Pair[];
  readonly lines: readonly Pair[];
}

/** A cell of `line` as it is written between its pipes; a missing one is a space. */
export function rawCell(line: TableLine, column: number): string {
  const cell = line.cells[column];
  return cell === undefined ? ' ' : line.text.slice(cell.inner - line.from, cell.to - line.from);
}

/** A cell taken out of a line. */
function cellOut(line: TableLine, column: number): TextEdit[] {
  const cell = line.cells[column];
  if (cell === undefined) {
    return [];
  }
  // A single column needs a pipe beside its dashes to be a table.
  const bare = line.cells.length === 2 && line.closing === line.to;
  const last = column === line.cells.length - 1;
  const out: TextEdit = { from: cell.from, to: cell.to, insert: bare && last ? ' |' : '' };
  return bare && !last ? [out, { from: line.to, to: line.to, insert: ' |' }] : [out];
}

/** A cell put into a line behind `after` (-1: as the first one); a line that is too short is filled up. */
function cellIn(line: TableLine, after: number, written: string): TextEdit {
  if (after < 0) {
    const first = line.cells[0]!;
    const at = first.from;
    return { from: at, to: at, insert: first.inner > first.from ? `|${written}` : `${written}|` };
  }
  const beside = line.cells[after];
  const at = beside === undefined ? line.closing : beside.to;
  return { from: at, to: at, insert: `${'|  '.repeat(Math.max(0, after + 1 - line.cells.length))}|${written}` };
}

/** The places of the columns: new, removed, renamed or aligned another way, each one place whatever its cells. */
export function columnDrafts(tables: MatchedTables): Draft[] {
  const { before, now, columns } = tables;
  const drafts: Draft[] = [];
  const toNow = new Map(columns);
  const toBefore = new Map(columns.map(([b, n]): Pair => [n, b]));
  for (let n = 0; n < now.width; n++) {
    const b = toBefore.get(n);
    const draft = b === undefined ? newColumn(tables, n, columns.find((pair) => pair[1] > n)?.[0] ?? before.width) : changedColumn(tables, b, n);
    drafts.push(...(draft === null ? [] : [draft]));
  }
  for (let b = 0; b < before.width; b++) {
    if (!toNow.has(b)) {
      drafts.push(removedColumn(tables, b, columns.filter((pair) => pair[0] < b).at(-1)?.[1] ?? -1));
    }
  }
  return drafts;
}

function newColumn({ before, now }: MatchedTables, column: number, next: number): Draft {
  const cell = now.lines[0]!.cells[column]!;
  return {
    kind: 'column',
    change: 'inserted',
    block: 'table',
    from: cell.from,
    to: cell.to,
    before: '',
    shown: { from: cell.textFrom, to: cell.textFrom + cell.text.length },
    old: '',
    oldFrom: before.lines[0]!.cells[next]?.from ?? before.lines[0]!.closing,
    table: { type: 'column', column, beforeColumn: null, after: column - 1, cells: [] },
    undo: now.lines.flatMap((line) => cellOut(line, column)),
    mark: [before.from, next, cell.text],
  };
}

function changedColumn({ before, now }: MatchedTables, b: number, n: number): Draft | null {
  const was = before.lines[0]!.cells[b]!;
  const is = now.lines[0]!.cells[n]!;
  const aligned = alignmentOf(before, b) === alignmentOf(now, n);
  if (was.text === is.text && aligned) {
    return null;
  }
  const dashes = now.lines[1]!.cells[n]!;
  const undo: TextEdit[] = [];
  if (was.text !== is.text) {
    undo.push({ from: is.inner, to: is.to, insert: rawCell(before.lines[0]!, b) });
  }
  if (!aligned) {
    undo.push({ from: dashes.inner, to: dashes.to, insert: rawCell(before.lines[1]!, b) });
  }
  return {
    kind: 'column',
    change: 'changed',
    block: 'table',
    from: is.inner,
    to: is.to,
    before: rawCell(before.lines[0]!, b),
    shown: { from: is.textFrom, to: is.textFrom + is.text.length },
    old: was.text,
    oldFrom: was.textFrom,
    table: { type: 'column', column: n, beforeColumn: b, after: n - 1, cells: [] },
    undo,
    mark: [before.from, b, is.text, alignmentOf(now, n)],
  };
}

function removedColumn({ before, now, lines }: MatchedTables, column: number, after: number): Draft {
  const toBefore = new Map(lines.map(([b, n]): Pair => [n, b]));
  const wasIn = now.lines.map((_, n) => {
    const b = toBefore.get(n);
    return b === undefined ? null : before.lines[b]!;
  });
  const undo = now.lines.map((line, n) => {
    const was = wasIn[n] ?? null;
    return cellIn(line, after, was === null ? '  ' : rawCell(was, column));
  });
  const cell = before.lines[0]!.cells[column]!;
  const at = undo[0]!.from;
  return {
    kind: 'column',
    change: 'removed',
    block: 'table',
    from: at,
    to: at,
    before: undo[0]!.insert,
    shown: { from: at, to: at },
    old: cell.text,
    oldFrom: cell.textFrom,
    table: {
      type: 'column',
      column: null,
      beforeColumn: column,
      after,
      cells: wasIn.filter((_, n) => n !== 1).map((was) => (was === null ? '' : cellText(was, column))),
    },
    undo,
    mark: [before.from, column],
  };
}
