import { describe, expect, it } from 'vitest';
import { cellMove } from './table-cell-nav';

const SIZE = { rows: 3, cols: 2 };

describe('cellMove', () => {
  it('Tab walks the row, wraps to the next and adds a row after the last cell', () => {
    expect(cellMove({ row: 0, col: 0 }, SIZE, 'Tab')).toEqual({ kind: 'cell', row: 0, col: 1 });
    expect(cellMove({ row: 0, col: 1 }, SIZE, 'Tab')).toEqual({ kind: 'cell', row: 1, col: 0 });
    expect(cellMove({ row: 2, col: 1 }, SIZE, 'Tab')).toEqual({ kind: 'addRow' });
  });

  it('Shift+Tab and Left walk back and stop at the first cell', () => {
    expect(cellMove({ row: 1, col: 0 }, SIZE, 'ShiftTab')).toEqual({ kind: 'cell', row: 0, col: 1 });
    expect(cellMove({ row: 0, col: 0 }, SIZE, 'Left')).toEqual({ kind: 'stay' });
  });

  it('Right stops at the last cell instead of adding a row', () => {
    expect(cellMove({ row: 2, col: 1 }, SIZE, 'Right')).toEqual({ kind: 'stay' });
  });

  it('Enter and the vertical arrows move by column and leave the table at its edges', () => {
    expect(cellMove({ row: 0, col: 1 }, SIZE, 'Enter')).toEqual({ kind: 'cell', row: 1, col: 1 });
    expect(cellMove({ row: 2, col: 0 }, SIZE, 'Enter')).toEqual({ kind: 'exit', dir: 'below' });
    expect(cellMove({ row: 2, col: 0 }, SIZE, 'Down')).toEqual({ kind: 'exit', dir: 'below' });
    expect(cellMove({ row: 0, col: 0 }, SIZE, 'Up')).toEqual({ kind: 'exit', dir: 'above' });
    expect(cellMove({ row: 1, col: 1 }, SIZE, 'Up')).toEqual({ kind: 'cell', row: 0, col: 1 });
  });
});
