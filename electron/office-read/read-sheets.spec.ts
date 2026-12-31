import { describe, expect, it } from 'vitest';
import type { OfficeReading, OfficeWindow } from '../../shared/office-files';
import { smallBook, type SmallBook, type SmallSheet } from '../../test-support/small-office';
import { readOffice } from './read-office';

type Sheets = Extract<OfficeReading, { kind: 'sheets' }>;

function read(sheets: readonly SmallSheet[], book?: SmallBook, window: Partial<OfficeWindow> = {}): Sheets {
  const reading = readOffice(smallBook(sheets, book), { chars: 10_000, ...window });
  if (reading.kind !== 'sheets') {
    throw new Error(JSON.stringify(reading));
  }
  return reading;
}

const numbers = (count: number): string => Array.from({ length: count }, (_, at) => `<row r="${at + 1}"><c r="A${at + 1}"><v>${at + 1}</v></c><c r="C${at + 1}"><v>${at * 2}</v></c></row>`).join('');

describe('the sheets of a workbook', () => {
  it('have each cell as Excel shows it, with its formula', () => {
    const styles = '<numFmts><numFmt numFmtId="164" formatCode="#,##0.00\\ [$€-407]"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="14"/><xf numFmtId="9"/></cellXfs>';
    const rows =
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>' +
      '<row r="2"><c r="A2" s="1"><v>1234.5</v></c><c r="B2" s="2"><v>46387</v></c><c r="C2" s="3"><f>A2/$A$3</f><v>0.256</v></c></row>' +
      '<row r="3"><c r="A3"><v>0.30000000000000004</v></c><c r="B3" t="b"><v>1</v></c><c r="C3" t="e"><v>#DIV/0!</v></c><c r="D3"><f>SUM(A2:A3)</f></c></row>';
    const reading = read([{ name: 'Costs', rows }], { styles, texts: ['<t>Item | kind</t><rPh><t>x</t></rPh>', '<r><t>two</t></r><r><t xml:space="preserve">\nlines</t></r>'] });
    expect(reading.read).toEqual([
      {
        name: 'Costs',
        last: { row: 3, column: 'D' },
        rows: [
          { row: 1, text: 'A: Item \\| kind | B: two↵lines' },
          { row: 2, text: 'A: 1234.50 € | B: 2026-12-31 | C: 26% (=A2/$A$3)' },
          { row: 3, text: 'A: 0.3 | B: TRUE | C: #DIV/0! | D: (=SUM(A2:A3), not calculated yet)' },
        ],
      },
    ]);
  });

  it('move a formula that was filled down to the cell it is read in', () => {
    const rows = '<row r="2"><c r="C2"><f t="shared" si="0" ref="C2:C3">A2*$B$1+LOG10(B2)&amp;"A2"</f><v>1</v></c></row><row r="3"><c r="C3"><f t="shared" si="0"/><v>2</v></c></row>';
    expect(read([{ name: 'S', rows }]).read[0]!.rows[1]!.text).toBe('C: 2 (=A3*$B$1+LOG10(B3)&"A2")');
  });

  it('come in parts, each saying where it goes on, until every row was read once', () => {
    const seen: number[] = [];
    let range: string | undefined;
    for (let part = 0; part < 100; part += 1) {
      const [one] = read([{ name: 'S', rows: numbers(200) }], {}, { chars: 400, sheet: 's', ...(range === undefined ? {} : { range }) }).read;
      seen.push(...one!.rows.map(({ row }) => row));
      range = one!.next;
      if (range === undefined) {
        break;
      }
    }
    expect(seen).toEqual(Array.from({ length: 200 }, (_, at) => at + 1));
  });

  it('cut a row that is too long at a cell, and go on in it', () => {
    const rows = `<row r="4">${Array.from({ length: 26 }, (_, at) => `<c r="${String.fromCharCode(65 + at)}4" t="str"><v>twenty letters of text</v></c>`).join('')}</row>`;
    const [first] = read([{ name: 'S', rows }], {}, { chars: 120 }).read;
    expect(first).toMatchObject({ next: 'E4:Z4', rows: [{ row: 4 }] });
    expect(read([{ name: 'S', rows }], {}, { sheet: 'S', range: first!.next!, chars: 5000 }).read[0]!.rows[0]!.text).toMatch(/^E: .* \| Z: twenty letters of text$/);
  });

  it('are told by name, a hidden one too, and only the one that is asked for is read', () => {
    const sheets: SmallSheet[] = [{ name: 'A', rows: numbers(2) }, { name: 'Old', rows: numbers(3), hidden: true }];
    expect(read(sheets).read.map(({ name }) => name)).toEqual(['A', 'Old']);
    expect(read(sheets, {}, { sheet: 'old', range: 'C2:C3' })).toMatchObject({ sheets: [{ name: 'A' }, { name: 'Old', hidden: true }], read: [{ rows: [{ row: 2, text: 'C: 2' }, { row: 3, text: 'C: 4' }] }] });
    expect(read(sheets, {}, { sheet: 'none' })).toMatchObject({ read: [], missing: 'sheet' });
    expect(read(sheets, {}, { range: 'every row' })).toMatchObject({ read: [], missing: 'range' });
  });
});
