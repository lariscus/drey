/** A new Excel workbook from rows: real numbers and dates, formulas, a header that stays in view, columns as wide as their text. */
import { builtInFormat, cellName, columnName, LAST_COLUMN, LAST_ROW, type MadeOffice, type NewCell, type NewSheet, serialOf, shownNumber } from '../../shared/office-files';
import { checkedFormula } from './formula';
import { formatMistake } from './number-formats';
import { OFFICE_RELATIONS, officeFile, Relations, XML, xmlText, type Part } from './parts';

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const TYPES = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
const LONGEST_TEXT = 32_767;
const LONGEST_NAME = 31;
const [NARROWEST, WIDEST] = [8, 60];
const [DAY, MOMENT] = [14, 22];

/** What is wrong with the rows, in words the model can act on. */
class Mistake extends Error {}

/** The looks the cells need, each once; `id` is what a cell names. */
class Looks {
  private readonly formats: string[] = [];
  private readonly looks = ['0 0 0'];

  id(look: { readonly format: string | number; readonly bold?: boolean; readonly wrap?: boolean }): number {
    const key = `${this.formatId(look.format)} ${look.bold === true ? 1 : 0} ${look.wrap === true ? 1 : 0}`;
    const at = this.looks.indexOf(key);
    return at < 0 ? this.looks.push(key) - 1 : at;
  }

  /** The numbers below 164 are Excel's own. */
  private formatId(format: string | number): number {
    if (typeof format === 'number' || format === '') {
      return Number(format);
    }
    const at = this.formats.indexOf(format);
    return 164 + (at < 0 ? this.formats.push(format) - 1 : at);
  }

  xml(): string {
    const own = this.formats.map((format, at) => `<numFmt numFmtId="${164 + at}" formatCode="${xmlText(format)}"/>`).join('');
    const font = (bold: boolean): string => `<font>${bold ? '<b/>' : ''}<sz val="11"/><name val="Calibri"/><family val="2"/></font>`;
    const cells = this.looks.map((look) => {
      const [format, bold, wrap] = look.split(' ');
      return `<xf numFmtId="${format}" fontId="${bold}" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"${wrap === '1' ? ' applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' : '/>'}`;
    });
    return (
      `${XML}<styleSheet xmlns="${MAIN}">${own === '' ? '' : `<numFmts count="${this.formats.length}">${own}</numFmts>`}<fonts count="2">${font(false)}${font(true)}</fonts>` +
      '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      `<cellXfs count="${cells.length}">${cells.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`
    );
  }
}

/** `2026-12-31`, with a time or without, as Excel counts; null: a text. The first two months of 1900 it counts wrong. */
function dayOf(text: string): { readonly serial: number; readonly format: number } | null {
  const found = /^(\d{4}-\d\d-\d\d)(?:[T ](\d\d:\d\d(?::\d\d)?))?$/.exec(text);
  const moment = found === null ? NaN : Date.parse(`${found[1]}T${found[2] ?? '00:00'}Z`);
  if (found === null || !Number.isFinite(moment) || moment < Date.UTC(1900, 2, 1) || !new Date(moment).toISOString().startsWith(found[1]!)) {
    return null;
  }
  return { serial: serialOf(moment), format: found[2] === undefined ? DAY : MOMENT };
}

const widthOf = (text: string): number => Math.max(...text.split('\n').map((line) => [...line].length)) + 2;

class SheetXml {
  private readonly widths: number[] = [];
  private readonly header: boolean;

  constructor(
    private readonly sheet: NewSheet,
    private readonly looks: Looks,
    private readonly names: ReadonlySet<string>,
  ) {
    const [first, ...rest] = sheet.rows;
    this.header = first !== undefined && rest.length > 0 && first.some((cell) => cell !== null) && first.every((cell) => cell === null || (typeof cell === 'string' && !cell.startsWith('=') && dayOf(cell) === null));
  }

  xml(): string {
    const rows = this.sheet.rows.map((row, at) => {
      const cells = row.map((cell, column) => (cell === null || cell === '' ? '' : this.cell(cell, at + 1, column + 1))).join('');
      return cells === '' ? '' : `<row r="${at + 1}">${cells}</row>`;
    });
    const cols = Array.from(this.widths, (width = NARROWEST, at) => `<col min="${at + 1}" max="${at + 1}" width="${Math.min(WIDEST, Math.max(NARROWEST, width))}" customWidth="1"/>`).join('');
    const pane = this.header ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' : '';
    return `${XML}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0">${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>${cols === '' ? '' : `<cols>${cols}</cols>`}<sheetData>${rows.join('')}</sheetData></worksheet>`;
  }

  private wide(column: number, width: number): void {
    this.widths[column - 1] = Math.max(this.widths[column - 1] ?? 0, width);
  }

  private cell(cell: Exclude<NewCell, null>, row: number, column: number): string {
    const at = cellName({ row, column });
    const format = this.sheet.formats?.[column - 1] ?? '';
    const styled = (own: string | number): number => this.looks.id({ format: format === '' ? own : format, bold: this.header && row === 1 });
    if (typeof cell === 'boolean') {
      return `<c r="${at}" s="${styled('')}" t="b"><v>${cell ? 1 : 0}</v></c>`;
    }
    const day = typeof cell === 'string' ? dayOf(cell) : null;
    if (typeof cell === 'number' || day !== null) {
      const value = day?.serial ?? (cell as number);
      this.wide(column, widthOf(shownNumber(value, format === '' ? builtInFormat(day?.format ?? 0) : format)) + 1);
      return `<c r="${at}" s="${styled(day?.format ?? '')}"><v>${value}</v></c>`;
    }
    const text = cell as string;
    if (text.startsWith('=') && text.length > 1) {
      const formula = checkedFormula(text, this.names);
      if (typeof formula !== 'string') {
        throw new Mistake(`the formula in ${at} of "${this.sheet.name}" cannot be written: ${formula.mistake}`);
      }
      this.wide(column, 12);
      return `<c r="${at}" s="${styled('')}"><f>${xmlText(formula)}</f></c>`;
    }
    return this.text(text.replace(/^'(?==)/, '').replace(/\r\n?/g, '\n'), { at, row, column });
  }

  private text(text: string, { at, row, column }: { readonly at: string; readonly row: number; readonly column: number }): string {
    if (text.length > LONGEST_TEXT) {
      throw new Mistake(`the text in ${at} of "${this.sheet.name}" is longer than the ${LONGEST_TEXT} characters a cell holds`);
    }
    const width = widthOf(text);
    this.wide(column, width);
    const style = this.looks.id({ format: '', bold: this.header && row === 1, wrap: width > WIDEST || text.includes('\n') });
    return `<c r="${at}" s="${style}" t="inlineStr"><is><t${/^\s|\s$|\s\s/.test(text) ? ' xml:space="preserve"' : ''}>${xmlText(text)}</t></is></c>`;
  }
}

function checkNames(sheets: readonly NewSheet[]): void {
  const seen = new Set<string>();
  for (const { name } of sheets) {
    if (name.trim() === '' || name.length > LONGEST_NAME || /[[\]:*?/\\\p{Cc}]|^'|'$/u.test(name) || name.toLowerCase() === 'history') {
      throw new Mistake(`"${name}" cannot be the name of a sheet: at most ${LONGEST_NAME} characters, none of [ ] : * ? / \\, no ' at its ends, and not "History"`);
    }
    if (seen.has(name.toLowerCase())) {
      throw new Mistake(`two sheets are called "${name}"`);
    }
    seen.add(name.toLowerCase());
  }
}

function checkSheet({ name, rows, formats = [] }: NewSheet): void {
  const columns = rows.reduce((most, row) => Math.max(most, row.length), 0);
  if (rows.length > LAST_ROW || columns > LAST_COLUMN) {
    throw new Mistake(`"${name}" is larger than a sheet can be: ${LAST_ROW} rows to column ${columnName(LAST_COLUMN)}`);
  }
  const mistake = formats.flatMap((format) => (format === '' ? [] : (formatMistake(format) ?? [])))[0];
  if (mistake !== undefined) {
    throw new Mistake(mistake);
  }
}

export function excelFile(sheets: readonly NewSheet[], title: string): MadeOffice | { readonly mistake: string } {
  try {
    checkNames(sheets);
    sheets.forEach(checkSheet);
    const [looks, relations] = [new Looks(), new Relations()];
    const names = new Set(sheets.map(({ name }) => name.toLowerCase()));
    const pages = sheets.map((sheet, at): Part => ({ name: `xl/worksheets/sheet${at + 1}.xml`, type: `${TYPES}.worksheet+xml`, data: new SheetXml(sheet, looks, names).xml() }));
    const tabs = sheets.map(({ name }, at) => `<sheet name="${xmlText(name)}" sheetId="${at + 1}" r:id="${relations.add('worksheet', `worksheets/sheet${at + 1}.xml`)}"/>`).join('');
    relations.add('styles', 'styles.xml');
    // The results are not in the file: Excel calculates them when it opens it.
    const book = `${XML}<workbook xmlns="${MAIN}" xmlns:r="${OFFICE_RELATIONS}"><sheets>${tabs}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`;
    const parts: Part[] = [
      { name: 'xl/workbook.xml', type: `${TYPES}.sheet.main+xml`, data: book },
      { name: 'xl/_rels/workbook.xml.rels', data: relations.xml() },
      { name: 'xl/styles.xml', type: `${TYPES}.styles+xml`, data: looks.xml() },
      ...pages,
    ];
    return { bytes: officeFile('xl/workbook.xml', title, parts), left: [] };
  } catch (error) {
    if (error instanceof Mistake) {
      return { mistake: error.message };
    }
    throw error;
  }
}
