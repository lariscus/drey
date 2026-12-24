/**
 * Where a key in the open cell editor goes (req-596): pure geometry over
 * the rendered table (`row` 0 the header, `cols` the header's width).
 */

export type CellKey = 'Tab' | 'ShiftTab' | 'Enter' | 'Left' | 'Right' | 'Up' | 'Down';

export type CellMove =
  | { readonly kind: 'cell'; readonly row: number; readonly col: number }
  /** Tab in the last cell: a new row, its first cell opened. */
  | { readonly kind: 'addRow' }
  /** Off the table: close, caret on the line above or below it. */
  | { readonly kind: 'exit'; readonly dir: 'above' | 'below' }
  /** Nowhere to go: the editor stays where it is. */
  | { readonly kind: 'stay' };

export function cellMove(at: { row: number; col: number }, size: { rows: number; cols: number }, key: CellKey): CellMove {
  const lastRow = size.rows - 1;
  const lastCol = size.cols - 1;
  const cell = (row: number, col: number): CellMove => ({ kind: 'cell', row, col });
  switch (key) {
    case 'Tab':
    case 'Right':
      if (at.col < lastCol) {
        return cell(at.row, at.col + 1);
      }
      if (at.row < lastRow) {
        return cell(at.row + 1, 0);
      }
      return key === 'Tab' ? { kind: 'addRow' } : { kind: 'stay' };
    case 'ShiftTab':
    case 'Left':
      if (at.col > 0) {
        return cell(at.row, at.col - 1);
      }
      return at.row > 0 ? cell(at.row - 1, lastCol) : { kind: 'stay' };
    case 'Enter':
      return at.row < lastRow ? cell(at.row + 1, at.col) : { kind: 'exit', dir: 'below' };
    case 'Down':
      return at.row < lastRow ? cell(at.row + 1, at.col) : { kind: 'exit', dir: 'below' };
    case 'Up':
      return at.row > 0 ? cell(at.row - 1, at.col) : { kind: 'exit', dir: 'above' };
  }
}
