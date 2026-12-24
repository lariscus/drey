/**
 * The id column of a table (req-597). No formula: a column is the id column
 * when its header is `ID`, `#`, `No` or `Nr` (a trailing dot allowed, any
 * case) and every non-empty cell among its body rows is a whole number. A
 * row the editor adds gets the highest id plus one written into it as plain
 * text, so the id numbers itself; the ids that are there are never
 * renumbered. Pure: the rows in (`splitRow`'s, the header first, the
 * delimiter row left out).
 */

const ID_HEADERS: ReadonlySet<string> = new Set(['id', '#', 'no', 'no.', 'nr', 'nr.']);
const WHOLE_NUMBER = /^\d+$/;

interface IdColumn {
  readonly col: number;
  /** What a row added now gets: the highest id plus one. */
  readonly next: number;
}

function idColumnOf(rows: readonly (readonly string[])[]): IdColumn | null {
  const col = (rows[0] ?? []).findIndex((cell) => ID_HEADERS.has(cell.trim().toLowerCase()));
  if (col < 0) {
    return null;
  }
  let max = 0;
  for (const cells of rows.slice(1)) {
    const text = cells[col]?.trim() ?? '';
    if (text === '') {
      continue;
    }
    if (!WHOLE_NUMBER.test(text)) {
      return null;
    }
    max = Math.max(max, Number(text));
  }
  return { col, next: max + 1 };
}

/** The id column's index, or `null` when the table has none. */
export function idColumn(rows: readonly (readonly string[])[]): number | null {
  return idColumnOf(rows)?.col ?? null;
}

/** The cells of a row to add, `width` columns wide: empty, but for the next id in the id column. */
export function newRowCells(rows: readonly (readonly string[])[], width: number): string[] {
  const cells: string[] = Array<string>(Math.max(0, width)).fill('');
  const id = idColumnOf(rows);
  if (id !== null && id.col < cells.length) {
    cells[id.col] = String(id.next);
  }
  return cells;
}

/** The column a new row is typed into: the one after the id column when that is the first, else the first. */
export function newRowStartCol(rows: readonly (readonly string[])[], width: number): number {
  return Math.min(idColumn(rows) === 0 ? 1 : 0, Math.max(0, width - 1));
}
