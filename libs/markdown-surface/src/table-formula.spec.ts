import { describe, expect, it } from 'vitest';
import { contentRows, splitRow } from './table-edit';
import { evaluateTable, isFormula, parseNumber, type FormulaError, type FormulaResult, type FormulaRow } from './table-formula';

/**
 * req-597: a body cell whose source starts with `=` is a formula. The rows
 * go in as `splitRow` gives them, the header first and the delimiter row
 * left out; each formula cell comes back with its value or its error.
 */

type Rows = readonly (readonly string[])[];

const rowsOf = (source: string): Rows => contentRows(source.split('\n').map(splitRow));
const run = (lines: readonly string[], locale = 'en'): FormulaRow[] => evaluateTable(rowsOf(lines.join('\n')), { locale });
/** `formula` in the last column of one row over `Hours` 3 and `Rate` 80. */
const one = (formula: string, locale = 'en'): FormulaResult | null | undefined =>
  run(['| Hours | Rate | F |', '| --- | --- | --- |', `| 3 | 80 | ${formula} |`], locale)[0]?.[2];
/** A value whose text is its number (no grouping, a point). */
const value = (text: string): FormulaResult => ({ value: Number(text.replace(',', '')), text });
const fails = (error: FormulaError): FormulaResult => ({ error });

const PLAN = [
  '| ID | Task | Hours | Rate | Due date |',
  '| --- | --- | --- | --- | --- |',
  '| 1 | Setup | 3 | 80 | Mon |',
  '| 2 | Build | 5,5 | 90 | Tue |',
  '| 3 | Test | x | 70 | Wed |',
  '| 4 | Ship |  |  |  |',
];
/** `PLAN` with a sixth column that holds `formula` in body row `row`. */
const withFormula = (formula: string, row: number): string[] =>
  PLAN.map((line, i) => (i === 0 ? `${line} F |` : i === 1 ? `${line} --- |` : `${line} ${i - 2 === row ? formula : ''} |`));

describe('parseNumber', () => {
  it('reads a number with a decimal point or a decimal comma, signed or not', () => {
    expect(['3', '3.5', '3,5', '+4', '-2.5', '-2,5', '.5', ' 7 '].map(parseNumber)).toEqual([3, 3.5, 3.5, 4, -2.5, -2.5, 0.5, 7]);
  });

  it('reads nothing else: empty, a unit, two separators, a mark around it', () => {
    for (const text of ['', '   ', '3 kg', '1,000.50', '1 000', '3x', '1e3', '--3', '**3**', '=3']) {
      expect(parseNumber(text), text).toBeNull();
    }
  });
});

describe('isFormula', () => {
  it('is a cell that starts with `=`', () => {
    expect(isFormula('=SUM(Hours)')).toBe(true);
    expect(isFormula(' = 1 + 1 ')).toBe(true);
    expect(isFormula('=')).toBe(true);
  });

  it('is not other text, nor the highlight mark ==text== of the dialect', () => {
    for (const cell of ['1 + 1', '', '==urgent==', 'a = b', ' ==x== ']) {
      expect(isFormula(cell), cell).toBe(false);
    }
  });
});

describe('numbers and operators', () => {
  it('holds a literal, a decimal point or a decimal comma', () => {
    expect(one('=3')).toEqual(value('3'));
    expect(one('=3.5')).toEqual(value('3.5'));
    expect(one('=3,5')).toEqual(value('3.5'));
    expect(one('= .5 ')).toEqual(value('0.5'));
  });

  it('multiplies and divides before it adds and subtracts, left to right', () => {
    expect(one('=2+3*4')).toEqual(value('14'));
    expect(one('=(2+3)*4')).toEqual(value('20'));
    expect(one('=10/4')).toEqual(value('2.5'));
    expect(one('=7-2-3')).toEqual(value('2'));
    expect(one('=100/5/2')).toEqual(value('10'));
  });

  it('takes a unary minus, alone and in a product', () => {
    expect(one('=-3+5')).toEqual(value('2'));
    expect(one('=2*-3')).toEqual(value('-6'));
    expect(one('=--3')).toEqual(value('3'));
  });

  it('does not mind spaces around tokens', () => {
    expect(one('= 1 + 2 * 3 ')).toEqual(value('7'));
  });
});

describe('column references', () => {
  const cell = (formula: string, row = 0): FormulaResult | null | undefined => run(withFormula(formula, row))[row]?.[5];

  it('names a column by its header, whatever the case', () => {
    expect(cell('=Hours')).toEqual(value('3'));
    expect(cell('=hours')).toEqual(value('3'));
    expect(cell('=HOURS')).toEqual(value('3'));
  });

  it('reads the same row, never another', () => {
    expect(cell('=Hours', 1)).toEqual(value('5.5'));
    expect(cell('=Hours', 2)).toEqual(value('0'));
    expect(cell('=Hours*Rate', 1)).toEqual(value('495'));
  });

  it('writes a header with spaces in brackets', () => {
    expect(cell('=[Due date]')).toEqual(value('0'));
    expect(cell('=SUM([Due date])')).toEqual(value('0'));
  });

  it('names a column by its letter when no header has that name', () => {
    expect(cell('=A')).toEqual(value('1'));
    expect(cell('=B*0+C')).toEqual(value('3'));
    expect(cell('=c')).toEqual(value('3'));
    expect(cell('=E')).toEqual(value('0'));
    expect(cell('=AA')).toEqual(fails('unknown_column'));
  });

  it('lets a header that is a letter win over the letter', () => {
    expect(run(['| X | A |', '| - | - |', '| =A | 2 |'])[0][0]).toEqual(value('2'));
  });

  it('counts an empty cell, a short row and a cell that is no number as 0', () => {
    expect(cell('=Hours', 3)).toEqual(value('0'));
    expect(run(['| Hours | Total | Rate |', '| --- | --- | --- |', '| 3 | =Hours+Rate |'])[0][1]).toEqual(value('3'));
    expect(cell('=Task')).toEqual(value('0'));
  });
});

describe('aggregates', () => {
  const cell = (formula: string): FormulaResult | null | undefined => run([...PLAN, `|  | Total | ${formula} |  |  |`])[4]?.[2];

  it('sums, averages, takes the least and the most, and counts a column', () => {
    expect(cell('=SUM(Hours)')).toEqual(value('8.5'));
    expect(cell('=AVG(Hours)')).toEqual(value('4.25'));
    expect(cell('=MIN(Hours)')).toEqual(value('3'));
    expect(cell('=MAX(Hours)')).toEqual(value('5.5'));
    expect(cell('=COUNT(Hours)')).toEqual(value('2'));
  });

  it('skips the cells that are empty or no number', () => {
    expect(cell('=COUNT([Due date])')).toEqual(value('0'));
    expect(cell('=SUM([Due date])')).toEqual(value('0'));
  });

  it('takes the column by letter or in brackets, in any case, with spaces', () => {
    expect(cell('=SUM(C)')).toEqual(value('8.5'));
    expect(cell('=sum( hours )')).toEqual(value('8.5'));
    expect(cell('=COUNT([Due date])')).toEqual(value('0'));
    expect(cell('=SUM(Due date)')).toEqual(fails('parse_error'));
  });

  it('leaves every formula cell of the column out, so a total never holds itself', () => {
    expect(cell('=SUM(Hours)')).toEqual(value('8.5'));
    expect(cell('=COUNT(Hours)')).toEqual(value('2'));
    expect(run([...PLAN, '| 5 | Extra | =1000 |  |  |', '|  | Total | =SUM(Hours) |  |  |'])[5]?.[2]).toEqual(value('8.5'));
  });

  it('reads plain numbers only: a column of formula cells sums to 0, however many rows it has', () => {
    const rows = run(['| Hours | Cost |', '| --- | --- |', '| 3 | =Hours*2 |', '| 4 | =Hours*2 |', '|  | =SUM(Cost) |']);
    expect(rows[0][1]).toEqual(value('6'));
    expect(rows[2][1]).toEqual(value('0'));
  });

  it('is 0 for MIN and MAX of nothing, and a division by zero for AVG of nothing', () => {
    expect(cell('=MIN([Due date])')).toEqual(value('0'));
    expect(cell('=MAX([Due date])')).toEqual(value('0'));
    expect(cell('=AVG([Due date])')).toEqual(fails('division_by_zero'));
  });

  it('sits inside an arithmetic', () => {
    expect(cell('=SUM(Hours)*2+1')).toEqual(value('18'));
    expect(cell('=SUM(Hours)/COUNT(Hours)')).toEqual(value('4.25'));
  });
});

describe('a formula that reads another formula of its row', () => {
  it('uses its value, in column order', () => {
    const rows = run(['| Hours | Rate | Cost | Twice |', '| --- | --- | --- | --- |', '| 3 | 80 | =Hours*Rate | =Cost*2 |']);
    expect(rows[0].slice(2)).toEqual([value('240'), value('480')]);
  });

  it('follows a reference to a column on its right when that is no cycle', () => {
    const rows = run(['| A | B | C |', '| --- | --- | --- |', '| =B+1 | =C+1 | 3 |']);
    expect(rows[0]).toEqual([value('5'), value('4'), null]);
  });

  it('hands on the exact value, not the text with two decimals', () => {
    const rows = run(['| Third | Whole |', '| --- | --- |', '| =1/3 | =Third*3 |']);
    expect(rows[0][0]).toEqual({ value: 1 / 3, text: '0.33' });
    expect(rows[0][1]).toEqual(value('1'));
  });

  it('takes over the error of the other formula', () => {
    const rows = run(['| A | B |', '| --- | --- |', '| =Nope | =A+1 |']);
    expect(rows[0]).toEqual([fails('unknown_column'), fails('unknown_column')]);
  });

  it('is a cycle when the cells read each other, and says so', () => {
    expect(run(['| A | B |', '| --- | --- |', '| =B+1 | =A+1 |'])[0]).toEqual([fails('cycle'), fails('cycle')]);
    expect(run(['| A | B | C |', '| --- | --- | --- |', '| =B | =C | =A |'])[0]).toEqual([
      fails('cycle'),
      fails('cycle'),
      fails('cycle'),
    ]);
    expect(run(['| Hours |', '| --- |', '| =Hours |'])[0]).toEqual([fails('cycle')]);
  });
});

describe('errors', () => {
  it('names a column that is not there', () => {
    expect(one('=Nope')).toEqual(fails('unknown_column'));
    expect(one('=[Nope]')).toEqual(fails('unknown_column'));
    expect(one('=SUM(Nope)')).toEqual(fails('unknown_column'));
    expect(one('=[]')).toEqual(fails('unknown_column'));
  });

  it('does not parse what is no formula', () => {
    for (const formula of ['=', '=1+', '=(1+2', '=1 2', '=1A', '=SUM()', '=SUM(A B)', '=FOO(A)', '=SUM(A)B', '=1^2', '="x"', '=[Hours', '=)', '=)(3)']) {
      expect(one(formula), formula).toEqual(fails('parse_error'));
    }
  });

  it('divides by nothing', () => {
    expect(one('=1/0')).toEqual(fails('division_by_zero'));
    expect(one('=5/-0')).toEqual(fails('division_by_zero'));
    expect(one('=1/(2-2)')).toEqual(fails('division_by_zero'));
    expect(one('=Hours/0')).toEqual(fails('division_by_zero'));
  });

  it('is nothing where the cell is no formula at all', () => {
    expect(one('==urgent==')).toBeNull();
    expect(one('3 + 3')).toBeNull();
    expect(one('')).toBeNull();
  });
});

describe('the text of a value', () => {
  it('has at most two decimals and drops the zeros behind them', () => {
    expect(one('=2*3')).toEqual(value('6'));
    expect(one('=3.00')).toEqual(value('3'));
    expect(one('=2.50')).toEqual(value('2.5'));
    expect(one('=0.1+0.2')).toEqual({ value: 0.1 + 0.2, text: '0.3' });
    expect(one('=1/3')).toEqual({ value: 1 / 3, text: '0.33' });
    expect(one('=2.346')).toEqual({ value: 2.346, text: '2.35' });
  });

  it('reads a negative zero as zero', () => {
    expect(one('=0*-1')).toEqual({ value: -0, text: '0' });
  });

  it('follows the locale it is given: separator and grouping', () => {
    expect(one('=1234.5', 'en')).toEqual(value('1,234.5'));
    expect(one('=1234.5', 'de-DE')).toEqual({ value: 1234.5, text: '1.234,5' });
    expect(one('=1000', 'en')).toEqual(value('1,000'));
    expect(one('=2.5', 'de-DE')).toEqual({ value: 2.5, text: '2,5' });
  });
});

describe('the shape of the result', () => {
  it('has one row per body row and one entry per cell, null where the cell is no formula', () => {
    const rows = run(['| a | b | =1+1 |', '| - | - | - |', '| 1 | =2*2 | 3 |', '| =b |']);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual([null, value('4'), null]);
    expect(rows[1]).toEqual([value('0')]);
  });

  it('does not evaluate the header, and nothing for a table of header only', () => {
    expect(run(['| =7 | b |', '| - | - |', '| =1 | 2 |'])[0]).toEqual([value('1'), null]);
    expect(run(['| a | b |', '| - | - |'])).toEqual([]);
    expect(evaluateTable([])).toEqual([]);
  });
});
