/** A formula that was filled down stands in the file once; each other cell has it moved along. */
import { cellName, type CellPlace, cellPlace, columnName, columnNumber, LAST_COLUMN, LAST_ROW } from '../../shared/office-files';

/** Texts and names of sheets, which stay; then a cell, or a whole column or row of a range. */
const PARTS = /"(?:[^"]|"")*"|'(?:[^']|'')*'|(\$?)([a-z]{1,3})(\$?)(\d{1,7})(?![\w.(])|(\$?)([a-z]{1,3}):(\$?)([a-z]{1,3})(?![\w.(!])|(\$?)(\d{1,7}):(\$?)(\d{1,7})(?![\w.])|[\w.]+/gi;

export class SharedFormula {
  private readonly at: CellPlace;

  constructor(
    private readonly text: string,
    cell: string,
  ) {
    this.at = cellPlace(cell) ?? { row: 1, column: 1 };
  }

  for(cell: string): string {
    const to = cellPlace(cell) ?? this.at;
    const rows = to.row - this.at.row;
    const columns = to.column - this.at.column;
    // What leaves the sheet on one side comes in on the other, as Excel counts.
    const row = (fixed: string, name: string): string => (fixed === '' ? String(((Number(name) - 1 + rows + LAST_ROW) % LAST_ROW) + 1) : `$${name}`);
    const column = (fixed: string, name: string): string => (fixed === '' ? columnName(((columnNumber(name) - 1 + columns + LAST_COLUMN) % LAST_COLUMN) + 1) : `$${name}`);
    return cellName(to) === cellName(this.at) ? this.text : this.text.replace(PARTS, (whole: string, ...found: (string | undefined)[]) => {
      const [c1, col, r1, line, a1, first, a2, last, b1, top, b2, bottom] = found;
      if (col !== undefined) {
        return column(c1!, col) + row(r1!, line!);
      }
      if (first !== undefined) {
        return `${column(a1!, first)}:${column(a2!, last!)}`;
      }
      return top !== undefined ? `${row(b1!, top)}:${row(b2!, bottom!)}` : whole;
    });
  }
}
