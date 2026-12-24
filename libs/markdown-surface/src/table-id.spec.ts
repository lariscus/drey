import { describe, expect, it } from 'vitest';
import { contentRows, splitRow } from './table-edit';
import { idColumn, newRowCells, newRowStartCol } from './table-id';

/**
 * req-597: a table's id column numbers the rows the editor adds. The rows
 * go in as `splitRow` gives them, the header first and the delimiter row
 * left out.
 */

const rowsOf = (source: string): readonly (readonly string[])[] => contentRows(source.split('\n').map(splitRow));
const table = (header: string, ...cells: string[]) =>
  rowsOf([header, '| --- | --- | --- |', ...cells.map((row) => `| ${row} |`)].join('\n'));

describe('idColumn', () => {
  it('is the column whose header names an id, in any case and trimmed', () => {
    for (const header of ['ID', 'Id', 'id', '#', 'No', 'No.', 'Nr', 'Nr.', ' no. ']) {
      expect(idColumn(table(`| ${header} | Task | Owner |`, '1 | a | X')), header).toBe(0);
    }
  });

  it('is found wherever it stands', () => {
    expect(idColumn(table('| Task | Owner | Nr |', 'a | X | 7'))).toBe(2);
  });

  it('is none under another header, or close to one', () => {
    for (const header of ['Topic', 'ID number', 'Numbers', 'No 1', '#tag', '']) {
      expect(idColumn(table(`| ${header} | Task | Owner |`, '1 | a | X')), header).toBeNull();
    }
    expect(idColumn([])).toBeNull();
  });

  it('is none when a cell in it is not a whole number', () => {
    for (const cell of ['x', '1.5', '1,5', '1a', '-1', '+1', '=1', '1 000']) {
      expect(idColumn(table('| ID | Task | Owner |', `1 | a | X`, `${cell} | b | Y`)), cell).toBeNull();
    }
  });

  it('lets an empty cell be, and leading zeros', () => {
    expect(idColumn(table('| ID | Task | Owner |', '1 | a | X', '  | b | Y', '007 | c | Z'))).toBe(0);
  });
});

describe('newRowCells', () => {
  it('are empty, with the next id in the id column', () => {
    expect(newRowCells(rowsOf('| Nr | Task | Hours |\n| --- | --- | --- |\n| 1 | a | 3 |\n| 2 | b | 4 |'), 3)).toEqual(['3', '', '']);
    expect(newRowCells(rowsOf('| Task | Nr | Hours |\n| --- | --- | --- |\n| a | 9 | 3 |'), 3)).toEqual(['', '10', '']);
  });

  it('are empty without an id column, and none without a width', () => {
    expect(newRowCells(rowsOf('| Topic | Task |\n| --- | --- |\n| 1 | a |'), 2)).toEqual(['', '']);
    expect(newRowCells([], 0)).toEqual([]);
  });
});

describe('newRowStartCol', () => {
  it('is the cell after the id column when that is the first, else the first', () => {
    const idFirst = rowsOf('| ID | Task |\n| --- | --- |\n| 1 | a |');
    expect(newRowStartCol(idFirst, 2)).toBe(1);
    expect(newRowStartCol(rowsOf('| Task | Nr |\n| --- | --- |\n| a | 1 |'), 2)).toBe(0);
    expect(newRowStartCol(rowsOf('| Topic | Task |\n| --- | --- |\n| 1 | a |'), 2)).toBe(0);
  });

  it('is never past the last column', () => {
    expect(newRowStartCol(rowsOf('| ID |\n| --- |\n| 1 |'), 1)).toBe(0);
    expect(newRowStartCol([], 0)).toBe(0);
  });
});
