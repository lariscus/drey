import { contentRows, splitRow, tableAt } from './table-edit';
import { newRowCells } from './table-id';

/**
 * Cell-level reads and writes on a GFM pipe table (req-596): the Live
 * Preview cell editor and the cell-rectangle copy. Pure text in, one
 * replacement out -- the caller dispatches it.
 *
 * Rows are SOURCE rows: 0 the header, 1 the delimiter row, 2 and on the
 * body. `renderedToSourceRow` maps a rendered `<tr>` index to one.
 */

/** One replacement in the document: `from`..`to` becomes `insert`. */
export interface CellChange {
  readonly from: number;
  readonly to: number;
  readonly insert: string;
}

/** A rendered table's `<tr>` index -> its source row (the delimiter row has no `<tr>`). */
export function renderedToSourceRow(rendered: number): number {
  return rendered <= 0 ? 0 : rendered + 1;
}

/** The text a cell editor shows: the cell's source with `\|` read as `|`. */
export function unescapeCell(source: string): string {
  return source.replace(/\\\|/g, '|');
}

/** The source a cell editor's value is written as: `|` escaped, one line. */
export function escapeCell(value: string): string {
  return value
    .replace(/\r?\n|\r/g, ' ')
    .replace(/\|/g, '\\|')
    .trim();
}

/**
 * The span of cell `col` inside one table line, between its pipes (the
 * padding spaces included), or `null` when the line has fewer cells.
 */
export function cellSpan(line: string, col: number): { from: number; to: number } | null {
  const lead = line.length - line.trimStart().length;
  const end = line.trimEnd().length;
  let from = line[lead] === '|' ? lead + 1 : lead;
  let index = 0;
  for (let i = from; i <= end; i++) {
    const closing = i === end || (line[i] === '|' && line[i - 1] !== '\\');
    if (!closing) {
      continue;
    }
    if (i === end && from >= end && end > lead) {
      return null; // the line's closing pipe: nothing after it is a cell
    }
    if (index === col) {
      // A row without a closing pipe ends at its last character, not at a trailing space run.
      return { from, to: i === end ? line.length : i };
    }
    if (i === end) {
      return null;
    }
    index++;
    from = i + 1;
  }
  return null;
}

/** Line `row` of the table starting at `tableFrom`: its text and document offset. */
function tableLine(text: string, tableFrom: number, row: number): { text: string; from: number } | null {
  let from = tableFrom;
  for (let i = 0; i < row; i++) {
    const nl = text.indexOf('\n', from);
    if (nl < 0) {
      return null;
    }
    from = nl + 1;
  }
  const nl = text.indexOf('\n', from);
  return { text: text.slice(from, nl < 0 ? text.length : nl), from };
}

/** Whether a table starts at `tableFrom` and has a source row `row` (never the delimiter row). */
function validRow(text: string, tableFrom: number, row: number): boolean {
  const table = tableAt(text, tableFrom);
  return table !== null && table.from === tableFrom && row !== 1 && row >= 0 && row < table.rows.length;
}

/** What the cell editor opens with for cell (`row`, `col`): its raw source, `\|` as `|`. */
export function readCell(text: string, tableFrom: number, row: number, col: number): string | null {
  if (!validRow(text, tableFrom, row)) {
    return null;
  }
  const line = tableLine(text, tableFrom, row);
  if (line === null) {
    return null;
  }
  const cells = splitRow(line.text);
  return col < cells.length ? unescapeCell(cells[col]) : '';
}

/**
 * The change that writes `value` into cell (`row`, `col`): only that cell's
 * span is replaced (` value `, escaped) -- the other cells and the pipe
 * columns stay byte for byte. A row shorter than `col` gets the missing
 * cells appended. `null` when the cell does not exist or would not change.
 */
export function writeCell(text: string, tableFrom: number, row: number, col: number, value: string): CellChange | null {
  if (!validRow(text, tableFrom, row) || col < 0) {
    return null;
  }
  const line = tableLine(text, tableFrom, row);
  if (line === null) {
    return null;
  }
  const escaped = escapeCell(value);
  const span = cellSpan(line.text, col);
  if (span !== null) {
    if (line.text.slice(span.from, span.to).trim() === escaped) {
      return null;
    }
    const closed = span.to < line.text.length;
    const insert = closed ? ` ${escaped} ` : ` ${escaped}`;
    return { from: line.from + span.from, to: line.from + span.to, insert };
  }
  const existing = splitRow(line.text).length;
  const trimmed = line.text.trimEnd();
  const opener = trimmed.endsWith('|') && !trimmed.endsWith('\\|') ? '' : ' |';
  const fillers = '  |'.repeat(Math.max(0, col - existing));
  return { from: line.from + trimmed.length, to: line.from + line.text.length, insert: `${opener}${fillers} ${escaped} |` };
}

/**
 * The change that appends a row below the table's last line: empty cells of
 * the header's width, the next id in an id column (req-597).
 */
export function appendRow(text: string, tableFrom: number): CellChange | null {
  const table = tableAt(text, tableFrom);
  if (table === null || table.from !== tableFrom) {
    return null;
  }
  const cols = table.rows[0]?.length ?? 0;
  if (cols < 1) {
    return null;
  }
  const cells = newRowCells(contentRows(table.rows), cols);
  return { from: table.to, to: table.to, insert: `\n| ${cells.join(' | ')} |` };
}

/** A cell rectangle of a table: source rows (delimiter excluded) and columns, inclusive. */
export interface CellRect {
  readonly rows: readonly number[];
  readonly fromCol: number;
  readonly toCol: number;
}

/**
 * The rectangle as a Markdown table: the cells' source as written, the
 * rectangle's first row as the header, the source's alignment kept per
 * column. `null` when no table starts at `tableFrom`.
 */
export function rectMarkdown(text: string, tableFrom: number, rect: CellRect): string | null {
  const table = tableAt(text, tableFrom);
  if (table === null || table.from !== tableFrom || rect.rows.length === 0) {
    return null;
  }
  const cols: number[] = [];
  for (let c = rect.fromCol; c <= rect.toCol; c++) {
    cols.push(c);
  }
  const row = (cells: readonly string[]): string => `| ${cols.map((c) => cells[c] ?? '').join(' | ')} |`;
  const delimiter = table.rows[1] ?? [];
  const align = cols.map((c) => {
    const cell = (delimiter[c] ?? '').trim();
    return `${cell.startsWith(':') ? ':' : ''}---${cell.endsWith(':') && cell.length > 1 ? ':' : ''}`;
  });
  const [head, ...body] = rect.rows.map((r) => table.rows[r] ?? []);
  return [row(head), `| ${align.join(' | ')} |`, ...body.map(row)].join('\n');
}

/** Rendered cell texts as tab-separated lines (a tab or newline inside a cell becomes a space). */
export function rectTsv(cells: readonly (readonly string[])[]): string {
  return cells.map((row) => row.map((cell) => cell.replace(/[\t\r\n]+/g, ' ').trim()).join('\t')).join('\n');
}
