import { newRowCells, newRowStartCol } from './table-id';
import type { Edit } from './toolbar-commands';

/**
 * Row and column operations on a GFM pipe table (req-468): the editor context
 * menu's table group. Pure text in, one replacement out, like
 * `toolbar-commands.ts` -- the caller dispatches the `Edit`.
 *
 * The table is the run of `|`-bearing lines around `pos` whose second line is
 * the delimiter row. Rows the operation rewrites are written back as
 * `| a | b |` (cell text trimmed); rows it leaves alone keep their source.
 * A row an operation inserts gets the next id of an id column written into
 * it (`table-id.ts`, req-597).
 */
export type TableOp =
  | 'rowAbove'
  | 'rowBelow'
  | 'colLeft'
  | 'colRight'
  | 'deleteRow'
  | 'deleteCol'
  | 'deleteTable';

export const TABLE_OPS: readonly TableOp[] = ['rowAbove', 'rowBelow', 'colLeft', 'colRight', 'deleteRow', 'deleteCol', 'deleteTable'];

/** The table `pos` sits in: its lines, their offsets, the caret's row and column. */
export interface TableAt {
  /** Offset of the first line's start. */
  readonly from: number;
  /** Offset of the last line's end (before its newline). */
  readonly to: number;
  /** One entry per line: its cells, trimmed, without the outer pipes. */
  readonly rows: readonly (readonly string[])[];
  /** 0 the header, 1 the delimiter row, 2 and on the body. */
  readonly row: number;
  readonly col: number;
}

const DELIMITER_CELL = /^\s*:?-+:?\s*$/;

/** The cells of one table line: outer pipes dropped, split on unescaped `|`, trimmed. */
export function splitRow(line: string): string[] {
  let body = line.trim();
  if (body.startsWith('|')) {
    body = body.slice(1);
  }
  if (body.endsWith('|') && !body.endsWith('\\|')) {
    body = body.slice(0, -1);
  }
  const cells: string[] = [];
  let cell = '';
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '\\' && body[i + 1] === '|') {
      cell += '\\|';
      i++;
    } else if (ch === '|') {
      cells.push(cell.trim());
      cell = '';
    } else {
      cell += ch;
    }
  }
  cells.push(cell.trim());
  return cells;
}

function isDelimiterRow(line: string): boolean {
  return line.includes('-') && splitRow(line).every((cell) => DELIMITER_CELL.test(cell));
}

/** The column of `offset` inside `line`: the number of unescaped pipes before it, less a leading one. */
function columnAt(line: string, offset: number): number {
  const lead = line.length - line.trimStart().length;
  let col = 0;
  for (let i = 0; i < offset && i < line.length; i++) {
    if (line[i] === '|' && line[i - 1] !== '\\' && i !== lead) {
      col++;
    }
  }
  return col;
}

/**
 * The offset inside `line` where cell `col` starts (just after its opening
 * pipe): how a click on a rendered table cell maps back to the source.
 */
export function cellOffset(line: string, col: number): number {
  let i = line.length - line.trimStart().length;
  if (line[i] === '|') {
    i++;
  }
  for (let count = 0; i < line.length && count < col; i++) {
    if (line[i] === '|' && line[i - 1] !== '\\') {
      count++;
    }
  }
  return i;
}

/** The table around `pos`, or `null` when `pos` is in none. */
export function tableAt(text: string, pos: number): TableAt | null {
  const lines = text.split('\n');
  const starts: number[] = [];
  let offset = 0;
  for (const line of lines) {
    starts.push(offset);
    offset += line.length + 1;
  }
  let index = starts.findIndex((start, i) => pos >= start && pos <= start + lines[i].length);
  if (index < 0 || !lines[index].includes('|')) {
    return null;
  }
  let first = index;
  while (first > 0 && lines[first - 1].includes('|')) {
    first--;
  }
  let last = index;
  while (last < lines.length - 1 && lines[last + 1].includes('|')) {
    last++;
  }
  // A header line directly over a delimiter row starts the table: skip `|` lines of a paragraph above it.
  while (first + 1 <= last && !isDelimiterRow(lines[first + 1])) {
    first++;
  }
  if (first + 1 > last || index < first) {
    return null;
  }
  const rows = lines.slice(first, last + 1).map(splitRow);
  index -= first;
  return {
    from: starts[first],
    to: starts[last] + lines[last].length,
    rows,
    row: index,
    col: Math.min(columnAt(lines[first + index], pos - starts[first + index]), rows[index].length - 1),
  };
}

/** The header (0) and the body rows among `tableAt`'s `rows`: the delimiter row left out. */
export function contentRows(rows: readonly (readonly string[])[]): readonly (readonly string[])[] {
  return rows.filter((_, index) => index !== 1);
}

function writeRow(cells: readonly string[]): string {
  return `| ${cells.join(' | ')} |`;
}

function width(table: TableAt): number {
  return Math.max(...table.rows.map((r) => r.length));
}

function padded(cells: readonly string[], n: number, fill: string): string[] {
  return [...cells, ...Array<string>(Math.max(0, n - cells.length)).fill(fill)];
}

/** Whether `op` applies where `table` has its caret (the menu disables the rest). */
export function tableOpAllowed(table: TableAt, op: TableOp): boolean {
  switch (op) {
    case 'rowAbove':
    case 'deleteRow':
      return table.row >= 2;
    case 'deleteCol':
      return width(table) > 1;
    default:
      return true;
  }
}

/**
 * The edit `op` makes on the table around `pos`, or `null` when there is no
 * table there or `op` does not apply (a header has no row above it and cannot
 * be deleted on its own; the last column goes with *Delete table*).
 */
export function applyTableEdit(text: string, pos: number, op: TableOp): Edit | null {
  const table = tableAt(text, pos);
  if (table === null || !tableOpAllowed(table, op)) {
    return null;
  }
  const n = width(table);
  if (op === 'deleteTable') {
    const to = text[table.to] === '\n' ? table.to + 1 : table.to;
    return { from: table.from, to, insert: '', selFrom: table.from, selTo: table.from };
  }
  let rows = table.rows.map((r) => [...r]);
  let caretRow = table.row;
  let caretCol = table.col;
  switch (op) {
    case 'rowAbove':
    case 'rowBelow': {
      const at = op === 'rowAbove' ? table.row : Math.max(table.row + 1, 2);
      const content = contentRows(table.rows);
      rows.splice(at, 0, newRowCells(content, n));
      caretRow = at;
      // The id numbers itself; typing starts in the cell after it.
      caretCol = newRowStartCol(content, n);
      break;
    }
    case 'deleteRow':
      rows.splice(table.row, 1);
      caretRow = Math.min(table.row, rows.length - 1);
      caretCol = 0;
      break;
    case 'colLeft':
    case 'colRight': {
      const at = op === 'colLeft' ? table.col : table.col + 1;
      rows = rows.map((r, i) => {
        const cells = padded(r, n, i === 1 ? '---' : '');
        cells.splice(at, 0, i === 1 ? '---' : '');
        return cells;
      });
      caretCol = at;
      break;
    }
    case 'deleteCol':
      rows = rows.map((r) => r.filter((_, c) => c !== table.col));
      caretCol = Math.min(table.col, n - 2);
      break;
  }
  const out = rows.map(writeRow);
  // The caret: just inside the target cell (after its "| " and the cells before it).
  let sel = table.from;
  for (let i = 0; i < caretRow; i++) {
    sel += out[i].length + 1;
  }
  sel += 2 + rows[caretRow].slice(0, caretCol).reduce((sum, cell) => sum + cell.length + 3, 0);
  return { from: table.from, to: table.to, insert: out.join('\n'), selFrom: sel, selTo: sel };
}
