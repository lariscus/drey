import type { Pair } from './align';
import type { Draft } from './draft';
import { columnDrafts, type MatchedTables, rawCell } from './table-columns';
import { alignmentOf, cellText, type TableLine, tableOf } from './table-lines';
import { matchTables } from './table-match';
import type { CellChange, TextSpan, WholeTableReason } from './types';
import { type Likeness, shortCellPieces, wordPieces } from './words';

/** The places inside a table that both texts have, or why it can only be shown as a whole. */
export function tableDrafts(before: string, was: TextSpan, now: string, is: TextSpan, likeness: Likeness): Draft[] | WholeTableReason {
  const tables = { before: tableOf(before, was), now: tableOf(now, is) };
  const match = matchTables(tables.before, tables.now, likeness);
  if ('whole' in match) {
    return match.whole;
  }
  const rows = new RowDrafts({ ...tables, ...match });
  return [...columnDrafts({ ...tables, ...match }), ...rows.all()];
}

/** The places of the rows; a row's cells of a column that came or went belong to that column's place. */
class RowDrafts {
  private readonly toBefore: ReadonlyMap<number, number>;
  /** The same columns on both sides: a line taken back is the line of before as it was written. */
  private readonly sameColumns: boolean;

  constructor(private readonly tables: MatchedTables) {
    const { columns, before, now } = tables;
    this.toBefore = new Map(columns.map(([b, n]): Pair => [n, b]));
    this.sameColumns = columns.length === before.width && columns.length === now.width;
  }

  all(): Draft[] {
    const { before, now, lines } = this.tables;
    const drafts: Draft[] = [];
    let b = 0;
    let n = 0;
    for (const [nextB, nextN] of [...lines, [before.lines.length, now.lines.length] as const]) {
      for (; b < nextB; b++) {
        drafts.push(this.removed(before.lines[b]!, n));
      }
      for (; n < nextN; n++) {
        drafts.push(this.inserted(n, before.lines[nextB]?.from ?? before.to));
      }
      if (nextB < before.lines.length) {
        const draft = this.matched(before.lines[nextB]!, nextN);
        drafts.push(...(draft === null ? [] : [draft]));
      }
      b = nextB + 1;
      n = nextN + 1;
    }
    return drafts;
  }

  /** A row as it is drawn: the row of dashes is none. */
  private drawn(line: number): number {
    return line === 0 ? 0 : line - 1;
  }

  private removed(was: TableLine, next: number): Draft {
    const { before, now, columns } = this.tables;
    const toNow = new Map(columns);
    const at = now.lines[next - 1]!.to;
    const cells = was.cells.map(
      (cell, b): CellChange => ({ column: toNow.get(b) ?? null, beforeColumn: b, before: cell.text, now: '', pieces: null, from: at, to: at }),
    );
    return {
      kind: 'row',
      change: 'removed',
      block: 'table',
      from: at,
      to: at,
      before: `\n${this.sameColumns ? was.text : this.inColumnsOfNow(was)}`,
      shown: { from: at, to: at },
      old: was.text,
      oldFrom: was.from,
      table: { type: 'row', row: null, after: this.drawn(next - 1), cells },
      mark: [before.from, was.from],
    };
  }

  private inserted(n: number, anchor: number): Draft {
    const { before, now, columns } = this.tables;
    const line = now.lines[n]!;
    const cells = line.cells.map(
      (cell, column): CellChange => ({
        column,
        beforeColumn: this.toBefore.get(column) ?? null,
        before: '',
        now: cell.text,
        pieces: null,
        from: cell.textFrom,
        to: cell.textFrom + cell.text.length,
      }),
    );
    return {
      kind: 'row',
      change: 'inserted',
      block: 'table',
      from: now.lines[n - 1]!.to,
      to: line.to,
      before: '',
      shown: { from: line.from, to: line.to },
      old: '',
      oldFrom: anchor,
      table: { type: 'row', row: this.drawn(n), after: this.drawn(n) - 1, cells },
      // An empty cell says nothing: it is there or not with the columns.
      mark: [before.from, anchor, ...columns.map(([, column]) => cellText(line, column)).filter((text) => text !== '')],
    };
  }

  /** A row both have: changed, or only written with other spaces, or the same. */
  private matched(was: TableLine, n: number): Draft | null {
    const { before, now } = this.tables;
    const line = now.lines[n]!;
    const cells = n < 2 ? [] : this.changedCells(was, line);
    const text = this.sameColumns && (n >= 2 || !this.headChanged(n)) ? was.text : this.withCellsOf(was, line, n);
    if (cells.length === 0 && text === line.text) {
      return null;
    }
    const quiet = cells.length === 0;
    return {
      kind: 'row',
      change: 'changed',
      block: quiet ? 'spacing' : 'table',
      quiet,
      from: line.from,
      to: line.to,
      before: text,
      shown: { from: line.from, to: line.to },
      old: was.text,
      oldFrom: was.from,
      table: { type: 'row', row: this.drawn(n), after: this.drawn(n) - 1, cells },
      mark: quiet ? [before.from, was.from] : [before.from, was.from, ...cells.flatMap((cell) => [cell.beforeColumn!, cell.now])],
    };
  }

  private changedCells(was: TableLine, line: TableLine): CellChange[] {
    return this.tables.columns.flatMap(([beforeColumn, column]): CellChange[] => {
      const old = cellText(was, beforeColumn);
      const text = cellText(line, column);
      if (old === text) {
        return [];
      }
      const from = line.cells[column]?.textFrom ?? line.closing;
      return [{ column, beforeColumn, before: old, now: text, pieces: wordPieces(old, text, from) ?? shortCellPieces(old, text, from), from, to: from + text.length }];
    });
  }

  /** Whether a column says something else in its header (line 0) or in the row of dashes (line 1): a place of its own. */
  private headChanged(n: number, only?: Pair): boolean {
    const { before, now, columns } = this.tables;
    return (only === undefined ? columns : [only]).some(([b, column]) =>
      n === 0 ? cellText(before.lines[0]!, b) !== cellText(now.lines[0]!, column) : alignmentOf(before, b) !== alignmentOf(now, column),
    );
  }

  /** `line` with the cells of before in the columns both have; what {@link headChanged} names stays. */
  private withCellsOf(was: TableLine, line: TableLine, n: number): string {
    const { columns } = this.tables;
    if (columns.some(([b, column]) => line.cells[column] === undefined && cellText(was, b) !== '')) {
      return this.inColumnsOfNow(was, line);
    }
    let out = '';
    let at = line.from;
    for (const pair of columns) {
      const cell = line.cells[pair[1]];
      if (cell !== undefined && !(n < 2 && this.headChanged(n, pair))) {
        out += line.text.slice(at - line.from, cell.inner - line.from) + rawCell(was, pair[0]);
        at = cell.to;
      }
    }
    return out + line.text.slice(at - line.from);
  }

  /** A row of before written for the columns of now; a new column keeps what `line` says there, else it is empty. */
  private inColumnsOfNow(was: TableLine, line?: TableLine): string {
    const cells = Array.from({ length: this.tables.now.width }, (_, n) => {
      const b = this.toBefore.get(n);
      return b !== undefined ? cellText(was, b) : line === undefined ? '' : cellText(line, n);
    });
    const indent = was.text.slice(0, was.text.length - was.text.trimStart().length);
    return `${indent}| ${cells.join(' | ')} |`;
  }
}
