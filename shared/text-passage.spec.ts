import { describe, expect, it } from 'vitest';
import { findPassage, passageLabel, type PassageName } from './text-passage';

/** The text of now with the passage replaced. */
const replacePassage = (given: string, now: string, name: PassageName, newText: string) => {
  const found = findPassage(given, now, name, newText);
  return found.ok ? { ...found, text: now.slice(0, found.from) + found.put + now.slice(found.to) } : found;
};

const words = (startsWith: string, endsWith: string): PassageName => ({ kind: 'words', startsWith, endsWith });
const cell = (row: string, column: string): PassageName => ({ kind: 'cell', row, column });

const TABLE = ['# Trips', '', '| Year | Trip | Remark |', '|---|---|---|', '| 2021 | **Lake** | We went by night train \\| bus. It rained. |', '| 2022 | Island | same |', '| 2023 | City | same |', ''].join('\n');
const PROSE = 'First paragraph, which is\nwrapped over two lines.\n\nSecond one ends here. And here.\n\n- one item ends here.\n- another item\n';

describe('a passage by its first and last words', () => {
  it('replaces the whole passage between them, over a line break too', () => {
    const done = replacePassage(PROSE, PROSE, words('paragraph, which', 'two lines.'), 'one.');
    expect(done).toMatchObject({ ok: true, old: 'paragraph, which is\nwrapped over two lines.' });
    expect(done.ok && done.text.startsWith('First one.\n\nSecond')).toBe(true);
  });

  it('never reaches over the end of a paragraph, an item or a cell', () => {
    expect(replacePassage(PROSE, PROSE, words('First', 'And here.'), 'x').ok).toBe(false);
    expect(replacePassage(PROSE, PROSE, words('one item', 'another item'), 'x').ok).toBe(false);
    expect(replacePassage(TABLE, TABLE, words('Lake', 'rained.'), 'x').ok).toBe(false);
  });

  it('refuses a name that fits two passages, and says where', () => {
    expect(replacePassage('a b c a b c\n', 'a b c a b c\n', words('a', 'c'), 'x')).toMatchObject({ ok: false, error: expect.stringContaining('fits 3 passages (line 1)') as string });
  });

  it('writes nothing when the passage is another one by now, and shows it', () => {
    const now = PROSE.replace('wrapped', 'broken by hand');
    expect(replacePassage(PROSE, now, words('First', 'lines.'), 'x')).toEqual({
      ok: false,
      error: 'the passage has changed since you were given the text. It reads now: "First paragraph, which is\\nbroken by hand over two lines."',
    });
  });

  it('finds the passage where typing above has moved it', () => {
    expect(replacePassage(PROSE, `New line.\n\n${PROSE}`, words('Second', 'And here.'), 'Short.')).toMatchObject({ ok: true, text: `New line.\n\n${PROSE.replace('Second one ends here. And here.', 'Short.')}` });
  });

  it('refuses a passage that stands twice in the text of now', () => {
    expect(replacePassage(PROSE, PROSE + PROSE, words('Second', 'And here.'), 'x').ok).toBe(false);
  });
});

describe('a table cell by row and column', () => {
  it('replaces the whole cell, an escaped bar in it included', () => {
    expect(replacePassage(TABLE, TABLE, cell('2021', 'Remark'), 'Night train.')).toMatchObject({
      ok: true,
      old: 'We went by night train \\| bus. It rained.',
      text: TABLE.replace('We went by night train \\| bus. It rained.', 'Night train.'),
    });
  });

  it('tells cells with equal text apart by their row', () => {
    expect(replacePassage(TABLE, TABLE, cell('2023', 'Remark'), 'new')).toMatchObject({ ok: true, text: TABLE.replace('| City | same |', '| City | new |') });
  });

  it('takes any cell only one row has, without its emphasis', () => {
    expect(replacePassage(TABLE, TABLE, cell('Lake', 'Year'), '2020')).toMatchObject({ ok: true, old: '2021' });
  });

  it('keeps the table a table: a bar is escaped and a line break becomes one inside the cell', () => {
    expect(replacePassage(TABLE, TABLE, cell('2022', 'Remark'), 'a | b\nc')).toMatchObject({ ok: true, text: TABLE.replace('| Island | same |', '| Island | a \\| b<br>c |') });
  });

  it('refuses a row that is not there, two rows of that name, and a row he has changed', () => {
    expect(replacePassage(TABLE, TABLE, cell('2030', 'Remark'), 'x')).toMatchObject({ ok: false, error: expect.stringContaining('| Year | Trip | Remark |') as string });
    expect(replacePassage(TABLE, TABLE, cell('same', 'Year'), 'x').ok).toBe(false);
    expect(replacePassage(TABLE, TABLE.replace('Island', 'Big island'), cell('2022', 'Remark'), 'x').ok).toBe(false);
  });

  it('keeps to the table that was meant where another one has the same row', () => {
    const row = '| Lake | same |';
    const two = `| Trip | Remark |\n|---|---|\n${row}\n\n| Trip | Cost |\n|---|---|\n${row}\n`;
    const now = two.replace(row, '| Lake | mine |');
    expect(replacePassage(two, now, cell('Lake', 'Cost'), 'x')).toMatchObject({ ok: false, error: expect.stringContaining('more than once') as string });
    expect(replacePassage(two, now, cell('Lake', 'Remark'), 'x').ok).toBe(false);
  });

  it('takes a row without its closing bar for no beginning of a longer one', () => {
    const table = '| A | B\n|---|---\n| 1 | same\n';
    expect(replacePassage(table, table.replace('| 1 | same', '| 1 | same, and mine'), cell('1', 'B'), 'x').ok).toBe(false);
    expect(replacePassage(table, `${table}| 1 | same, and more\n`, cell('1', 'B'), 'x')).toMatchObject({ ok: true, text: '| A | B\n|---|---\n| 1 | x\n| 1 | same, and more\n' });
  });

  it('stays one cell also where words of it are named', () => {
    expect(replacePassage(TABLE, TABLE, words('We went', 'bus.'), 'By | bus\nand foot.')).toMatchObject({ ok: true, text: TABLE.replace('We went by night train \\| bus.', 'By \\| bus<br>and foot.') });
  });

  it('fills an empty cell', () => {
    const table = '| A | B |\n|---|---|\n| 1 |  |\n';
    expect(replacePassage(table, table, cell('1', 'B'), 'x')).toMatchObject({ ok: true, text: '| A | B |\n|---|---|\n| 1 | x |\n' });
  });
});

it('names a long passage by its first and last words and its length', () => {
  expect(passageLabel('one two')).toBe('"one two" (7 characters)');
  expect(passageLabel('a b c d e f g h i')).toBe('"a b c d … g h i" (17 characters)');
});
