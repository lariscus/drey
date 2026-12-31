/** The names of cells: `AB12`, and ranges of them. */

export const LAST_ROW = 1_048_576;
export const LAST_COLUMN = 16_384;

export interface CellPlace {
  /** Counted from 1. */
  readonly row: number;
  readonly column: number;
}

export interface CellRange {
  readonly from: CellPlace;
  readonly to: CellPlace;
}

export function columnName(column: number): string {
  let left = column;
  let name = '';
  while (left > 0) {
    name = String.fromCharCode(65 + ((left - 1) % 26)) + name;
    left = Math.floor((left - 1) / 26);
  }
  return name;
}

export const columnNumber = (name: string): number => [...name.toUpperCase()].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0);

export const cellName = ({ row, column }: CellPlace): string => `${columnName(column)}${row}`;

export function cellPlace(name: string): CellPlace | null {
  const found = /^([a-z]{1,3})(\d{1,7})$/i.exec(name);
  return found === null ? null : { row: Number(found[2]), column: columnNumber(found[1]!) };
}

const CORNER = /^\$?([a-z]{1,3})?\$?(\d{1,7})?$/i;

/** `A1:D50`, `5:80`, `C:F`, `B7`, also with `$`; null: it is none of them. */
export function rangeOf(text: string): CellRange | null {
  const ends = text.trim().split(':');
  const [first, last] = ends.length === 1 ? [ends[0]!, ends[0]!] : [ends[0]!, ends[1]!];
  const [a, b] = [CORNER.exec(first), CORNER.exec(last)];
  if (ends.length > 2 || first === '' || last === '' || a === null || b === null || (a[1] === undefined) !== (b[1] === undefined) || (a[2] === undefined) !== (b[2] === undefined)) {
    return null;
  }
  const rows = [a[2] === undefined ? 1 : Number(a[2]), b[2] === undefined ? LAST_ROW : Number(b[2])];
  const columns = [a[1] === undefined ? 1 : columnNumber(a[1]), b[1] === undefined ? LAST_COLUMN : columnNumber(b[1])];
  return rows.includes(0) ? null : { from: { row: Math.min(...rows), column: Math.min(...columns) }, to: { row: Math.max(...rows), column: Math.max(...columns) } };
}
