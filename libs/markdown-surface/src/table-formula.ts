/**
 * Formulas in table cells (req-597). A body cell whose source starts with
 * `=` is a formula -- plain Markdown in the file, computed when the table
 * is drawn. (`==` opens the dialect's highlight mark, not a formula.) Pure:
 * the rows in, each formula cell's value or error out. The grammar of one
 * formula is `table-formula-syntax.ts`.
 *
 * A column is named by its header (case-insensitive, exact once trimmed; a
 * name with spaces or marks goes in brackets) or, when no header has the
 * name, by a letter (`A` is the first column). An aggregate reads the plain
 * numbers of a column's body rows -- formula cells stay out, so a total
 * never contains itself. Outside an aggregate a column is the same row's
 * cell: empty or not a number, it counts as 0; a formula there is evaluated
 * first (a cycle is an error).
 *
 * Rows are the header (0) and the body rows, the delimiter row left out.
 */

import { FormulaFault, parseFormula, type Aggregate, type Expr, type FormulaError } from './table-formula-syntax';

export type { FormulaError } from './table-formula-syntax';

export interface FormulaValue {
  readonly value: number;
  /** As a cell shows it: at most two decimals, no trailing zeros, in `locale`. */
  readonly text: string;
}

/** What a formula cell comes to: its value, or why it has none. */
export type FormulaResult = FormulaValue | { readonly error: FormulaError };

/** A body row as evaluated: each formula cell's result at its column, `null` where the cell is no formula. */
export type FormulaRow = readonly (FormulaResult | null)[];

export interface FormulaOptions {
  /** The locale of the values' text; the runtime's default when left out. */
  readonly locale?: string;
}

const NUMBER_CELL = /^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/;
const COLUMN_LETTER = /^[a-z]{1,3}$/;

/**
 * The number a cell's text is, or `null`: `.` and `,` are both the decimal
 * mark; a unit, a second separator or anything else makes it no number.
 */
export function parseNumber(text: string): number | null {
  const trimmed = text.trim();
  return NUMBER_CELL.test(trimmed) ? Number(trimmed.replace(',', '.')) : null;
}

/** Whether a cell's source is a formula: a leading `=`. (`==` opens the dialect's highlight mark.) */
export function isFormula(cell: string): boolean {
  const text = cell.trim();
  return text.startsWith('=') && !text.startsWith('==');
}

interface Table {
  readonly header: readonly string[];
  readonly body: readonly (readonly string[])[];
  readonly format: Intl.NumberFormat;
  /** Column names and letters resolved to indexes, once per table. */
  readonly columns: Map<string, number>;
}

/** The number of a column's cell in the row under evaluation. */
type CellValue = (col: number) => number;

/**
 * The body rows as evaluated, one `FormulaRow` each. The header is not
 * evaluated.
 */
export function evaluateTable(rows: readonly (readonly string[])[], options: FormulaOptions = {}): FormulaRow[] {
  const table: Table = {
    header: rows[0] ?? [],
    body: rows.slice(1),
    format: new Intl.NumberFormat(options.locale, { maximumFractionDigits: 2 }),
    columns: new Map(),
  };
  return table.body.map((cells) => evaluateRow(cells, table));
}

function evaluateRow(cells: readonly string[], table: Table): FormulaRow {
  const formulas = new Map<number, Expr | FormulaError>();
  cells.forEach((cell, col) => {
    if (isFormula(cell)) {
      formulas.set(col, outcome(() => parseFormula(cell)));
    }
  });
  // A formula cell's number or error once evaluated; `visiting` marks the cells of the chain being evaluated.
  const results = new Map<number, number | FormulaError | 'visiting'>();
  const valueOf: CellValue = (col) => {
    const cell = cells[col] ?? '';
    if (!isFormula(cell)) {
      return parseNumber(cell) ?? 0;
    }
    const known = results.get(col);
    if (known === 'visiting') {
      throw new FormulaFault('cycle');
    }
    if (known === undefined) {
      results.set(col, 'visiting');
      const formula = formulas.get(col) ?? 'parse_error';
      const result = typeof formula === 'string' ? formula : outcome(() => evaluate(formula, valueOf, table));
      results.set(col, result);
      return numberOrThrow(result);
    }
    return numberOrThrow(known);
  };
  return cells.map((cell, col) => {
    if (!isFormula(cell)) {
      return null;
    }
    const result = outcome(() => valueOf(col));
    // A negative zero reads as zero.
    return typeof result === 'number' ? { value: result, text: table.format.format(result === 0 ? 0 : result) } : { error: result };
  });
}

function numberOrThrow(result: number | FormulaError): number {
  if (typeof result === 'number') {
    return result;
  }
  throw new FormulaFault(result);
}

/** `run`'s result, or the fault it throws; any other exception reads as a formula that does not parse. */
function outcome<T>(run: () => T): T | FormulaError {
  try {
    return run();
  } catch (error) {
    return error instanceof FormulaFault ? error.kind : 'parse_error';
  }
}

function evaluate(expr: Expr, valueOf: CellValue, table: Table): number {
  switch (expr.kind) {
    case 'number':
      return expr.value;
    case 'cell':
      return valueOf(columnOf(table, expr.column));
    case 'aggregate':
      return aggregate(expr.fn, columnOf(table, expr.column), table);
    case 'negate':
      return -evaluate(expr.arg, valueOf, table);
    case 'binary': {
      const left = evaluate(expr.left, valueOf, table);
      const right = evaluate(expr.right, valueOf, table);
      if (expr.op === '+') {
        return left + right;
      }
      if (expr.op === '-') {
        return left - right;
      }
      if (expr.op === '*') {
        return left * right;
      }
      if (right === 0) {
        throw new FormulaFault('division_by_zero');
      }
      return left / right;
    }
  }
}

/** Over a column's plain numbers in the body rows; the formula cells among them stay out. */
function aggregate(fn: Aggregate, col: number, table: Table): number {
  const values: number[] = [];
  for (const cells of table.body) {
    const cell = cells[col] ?? '';
    if (!isFormula(cell)) {
      const value = parseNumber(cell);
      if (value !== null) {
        values.push(value);
      }
    }
  }
  const total = (): number => values.reduce((sum, value) => sum + value, 0);
  if (fn === 'COUNT') {
    return values.length;
  }
  if (fn === 'SUM') {
    return total();
  }
  if (fn === 'AVG') {
    // Nothing to average divides by zero, as a spreadsheet has it.
    if (values.length === 0) {
      throw new FormulaFault('division_by_zero');
    }
    return total() / values.length;
  }
  if (values.length === 0) {
    return 0;
  }
  return values.reduce((a, b) => (fn === 'MIN' ? Math.min(a, b) : Math.max(a, b)));
}

function columnOf(table: Table, name: string): number {
  const cached = table.columns.get(name);
  if (cached !== undefined) {
    return cached;
  }
  const col = resolveColumn(table.header, name);
  table.columns.set(name, col);
  return col;
}

/** A column's index: the header of that name, else the letter's column, else none. */
function resolveColumn(header: readonly string[], name: string): number {
  const wanted = name.trim().toLowerCase();
  const byName = header.findIndex((cell) => cell.trim() !== '' && cell.trim().toLowerCase() === wanted);
  if (byName >= 0) {
    return byName;
  }
  if (COLUMN_LETTER.test(wanted)) {
    const col = letterIndex(wanted);
    if (col < header.length) {
      return col;
    }
  }
  throw new FormulaFault('unknown_column');
}

/** `A` is 0, `Z` 25, `AA` 26. */
function letterIndex(letters: string): number {
  return [...letters].reduce((index, letter) => index * 26 + (letter.charCodeAt(0) - 96), 0) - 1;
}
