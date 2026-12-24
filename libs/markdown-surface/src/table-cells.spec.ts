import { describe, expect, it } from 'vitest';
import { appendRow, cellSpan, escapeCell, readCell, rectMarkdown, rectTsv, renderedToSourceRow, unescapeCell, writeCell } from './table-cells';
import { splitRow } from './table-edit';

const TABLE = ['| Topic | Owner | Due |', '| --- | :---: | ---: |', '| [[Q3 plan]] | Anna | **Fri** |', '| a \\| b | Ben |'].join('\n');
const DOC = `Intro\n\n${TABLE}\n\nAfter`;
const FROM = DOC.indexOf('| Topic');

const apply = (row: number, col: number, value: string): string | null => {
  const change = writeCell(DOC, FROM, row, col, value);
  return change === null ? null : DOC.slice(0, change.from) + change.insert + DOC.slice(change.to);
};

describe('renderedToSourceRow', () => {
  it('skips the delimiter row', () => {
    expect([0, 1, 2].map(renderedToSourceRow)).toEqual([0, 2, 3]);
  });
});

describe('escapeCell / unescapeCell', () => {
  it('escapes pipes and folds newlines to one line', () => {
    expect(escapeCell('a | b\nc')).toBe('a \\| b c');
    expect(unescapeCell('a \\| b')).toBe('a | b');
  });

  it('round-trips through splitRow', () => {
    for (const value of ['plain', 'a | b', '`x|y`', 'back\\slash', 'a \\| b', '[[Note|alias]]']) {
      const cells = splitRow(`| ${escapeCell(value)} | z |`);
      expect(unescapeCell(cells[0])).toBe(value);
      expect(cells[1]).toBe('z');
    }
  });
});

describe('cellSpan', () => {
  it('spans the text between the pipes, padding included', () => {
    expect(cellSpan('| a | bb |', 1)).toEqual({ from: 5, to: 9 });
    expect(cellSpan('a | b', 0)).toEqual({ from: 0, to: 2 });
    expect(cellSpan('a | b', 1)).toEqual({ from: 3, to: 5 });
  });

  it('is null past the last cell and skips escaped pipes', () => {
    expect(cellSpan('| a | b |', 2)).toBeNull();
    expect(cellSpan('| a \\| b | c |', 1)).toEqual({ from: 10, to: 13 });
  });
});

describe('readCell', () => {
  it('returns the raw source with escaped pipes read as pipes', () => {
    expect(readCell(DOC, FROM, 2, 0)).toBe('[[Q3 plan]]');
    expect(readCell(DOC, FROM, 2, 2)).toBe('**Fri**');
    expect(readCell(DOC, FROM, 3, 0)).toBe('a | b');
    expect(readCell(DOC, FROM, 3, 2)).toBe('');
  });

  it('refuses the delimiter row and a position that starts no table', () => {
    expect(readCell(DOC, FROM, 1, 0)).toBeNull();
    expect(readCell(DOC, 0, 0, 0)).toBeNull();
  });
});

describe('writeCell', () => {
  it('replaces only the one cell', () => {
    expect(apply(2, 1, 'Carla')).toBe(DOC.replace('| Anna |', '| Carla |'));
    expect(apply(0, 0, 'Subject')).toBe(DOC.replace('| Topic |', '| Subject |'));
  });

  it('escapes a typed pipe', () => {
    expect(apply(2, 1, 'A|B')).toBe(DOC.replace('| Anna |', '| A\\|B |'));
  });

  it('appends missing cells on a short row', () => {
    expect(apply(3, 2, 'Mon')).toBe(DOC.replace('| a \\| b | Ben |', '| a \\| b | Ben | Mon |'));
  });

  it('writes into a row without outer pipes', () => {
    const doc = 'a | b\n- | -\nc | d';
    const change = writeCell(doc, 0, 2, 1, 'x');
    expect(change && doc.slice(0, change.from) + change.insert + doc.slice(change.to)).toBe('a | b\n- | -\nc | x');
  });

  it('is null for an unchanged value and for the delimiter row', () => {
    expect(writeCell(DOC, FROM, 2, 1, 'Anna')).toBeNull();
    expect(writeCell(DOC, FROM, 1, 0, 'x')).toBeNull();
  });
});

describe('rectMarkdown', () => {
  it('writes the rectangle as a table with its first row as the header and the alignment kept', () => {
    expect(rectMarkdown(DOC, FROM, { rows: [0, 2], fromCol: 0, toCol: 1 })).toBe(
      ['| Topic | Owner |', '| --- | :---: |', '| [[Q3 plan]] | Anna |'].join('\n'),
    );
    expect(rectMarkdown(DOC, FROM, { rows: [2, 3], fromCol: 1, toCol: 2 })).toBe(
      ['| Anna | **Fri** |', '| :---: | ---: |', '| Ben |  |'].join('\n'),
    );
  });
});

describe('rectTsv', () => {
  it('joins cells with tabs and rows with newlines', () => {
    expect(rectTsv([['Topic', 'Owner'], ['Q3\tplan', 'An\nna']])).toBe('Topic\tOwner\nQ3 plan\tAn na');
  });
});

describe('appendRow', () => {
  it('adds an empty row of the header width below the last line', () => {
    const change = appendRow(DOC, FROM);
    expect(change && DOC.slice(0, change.from) + change.insert + DOC.slice(change.to)).toBe(
      DOC.replace('| a \\| b | Ben |', '| a \\| b | Ben |\n|  |  |  |'),
    );
  });

  it('writes the next id into the id column (req-597)', () => {
    const doc = '| Nr | Task |\n| --- | --- |\n| 1 | a |\n| 3 | b |';
    const change = appendRow(doc, 0);
    expect(change && doc.slice(0, change.from) + change.insert + doc.slice(change.to)).toBe(`${doc}\n| 4 |  |`);
  });
});
