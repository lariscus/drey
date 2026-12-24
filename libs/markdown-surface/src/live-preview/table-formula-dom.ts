import { Facet } from '@codemirror/state';
import { contentRows, splitRow } from '../table-edit';
import { evaluateTable, type FormulaError, type FormulaResult } from '../table-formula';
import { cellAt } from './table-cell-dom';

/**
 * Cell formulas on a drawn table (req-597): `TableWidget` calls
 * `applyTableFormulas` right after its `innerHTML`, and every formula cell
 * of the body shows its value as ordinary cell text. A formula without a
 * value shows `#ERR` in the quiet ink and its reason in the cell's `title`.
 * The reason strings are the host's catalog's, passed in through the
 * `tableFormulaMessages` facet.
 */

/** What a cell shows for a formula that has no value. */
export const FORMULA_ERROR_TEXT = '#ERR';

/** The reason of each formula error, named by its kind. */
export type TableFormulaMessages = Readonly<Record<FormulaError, string>>;

const DEFAULT_MESSAGES: TableFormulaMessages = {
  unknown_column: 'Unknown column',
  parse_error: 'Invalid formula',
  division_by_zero: 'Division by zero',
  cycle: 'Circular reference',
};

/** The formula errors' reasons; a surface that passes none gets the English defaults. */
export const tableFormulaMessages = Facet.define<TableFormulaMessages, TableFormulaMessages>({
  combine: (values) => values[0] ?? DEFAULT_MESSAGES,
});

/** Puts every formula cell's result into the drawn table. `source` is the table's Markdown. */
export function applyTableFormulas(widget: HTMLElement, source: string, messages: TableFormulaMessages): void {
  // Drawn row 0 is the header; the results start at the first body row.
  const table = evaluateTable(contentRows(source.split('\n').map(splitRow)));
  table.forEach((cells, row) => {
    cells.forEach((result, col) => {
      if (result === null) {
        return;
      }
      const cell = cellAt(widget, { row: row + 1, col });
      if (cell !== null) {
        draw(cell, result, messages);
      }
    });
  });
}

function draw(cell: HTMLTableCellElement, result: FormulaResult, messages: TableFormulaMessages): void {
  if ('error' in result) {
    cell.textContent = FORMULA_ERROR_TEXT;
    cell.title = messages[result.error];
    cell.classList.add('lp-formula-error');
    return;
  }
  cell.textContent = result.text;
}
