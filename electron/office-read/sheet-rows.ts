/** The rows of one sheet of a workbook, read without keeping the rest: a sheet may have a million of them. */
import { cellPlace, type CellRange, columnName, type SheetPart, type SheetRow, shownNumber } from '../../shared/office-files';
import { SharedFormula } from './shared-formula';
import type { FormatOf } from './sheet-styles';
import { readXml, type Attributes } from './xml';

/** What the cells of all sheets share. */
export interface Workbook {
  readonly texts: readonly string[];
  readonly formatOf: FormatOf;
  readonly from1904: boolean;
}

/** One cell while it is read. */
interface Cell {
  readonly place: { readonly row: number; readonly column: number };
  readonly type: string;
  readonly style: string | undefined;
  value: string;
  formula: string;
  about: Attributes | null;
}

/** On one line, and with a sign before what ends a cell. */
const flat = (text: string): string => text.replace(/\r?\n|\r/g, '↵').replace(/\|/g, '\\|');

/** More than this of one cell is cut, with a word on it: no other cell would fit beside it. */
const CELL_MAX = 8_000;

const cut = (text: string): string => (text.length > CELL_MAX ? `${text.slice(0, CELL_MAX)} [… ${text.length - CELL_MAX} more characters in this cell]` : text);

export class SheetRows {
  private readonly rows: SheetRow[] = [];
  private readonly shared = new Map<string, SharedFormula>();
  private readonly last = { row: 0, column: 0 };
  private cells: { readonly column: number; readonly text: string }[] = [];
  private cell: Cell | null = null;
  private row = 0;
  private column = 0;
  /** The element whose text is wanted. */
  private inside: 'v' | 'f' | 't' | null = null;
  private spelled = 0;
  /** Where the rows go on; `row`: only this one, whose cells had no room. */
  private next: { readonly row: number; readonly column: number; readonly alone: boolean } | undefined;

  constructor(
    private readonly book: Workbook,
    private readonly window: { readonly range: CellRange; readonly chars: number },
  ) {}

  /** `last`: how far the sheet goes, whatever was asked for. */
  read(xml: string): Pick<SheetPart, 'last' | 'rows' | 'next'> {
    readXml(xml, {
      open: (name, attributes) => this.open(name, attributes),
      text: (text) => this.text(text),
      close: (name) => this.close(name),
    });
    return { last: { row: this.last.row, column: columnName(this.last.column) }, rows: this.rows, ...(this.next === undefined ? {} : { next: this.goesOn(this.next) }) };
  }

  private goesOn({ row, column, alone }: NonNullable<SheetRows['next']>): string {
    const { to } = this.window.range;
    return `${columnName(column)}${row}:${columnName(Math.min(to.column, this.last.column))}${alone ? row : Math.min(to.row, this.last.row)}`;
  }

  private open(name: string, attributes: Attributes): void {
    if (name === 'row') {
      this.row = Number(attributes['r'] ?? this.row + 1);
      this.column = 0;
      this.cells = [];
    } else if (name === 'c') {
      const place = cellPlace(attributes['r'] ?? '') ?? { row: this.row, column: this.column + 1 };
      this.column = place.column;
      this.cell = { place, type: attributes['t'] ?? 'n', style: attributes['s'], value: '', formula: '', about: null };
    } else if (name === 'rPh') {
      this.spelled += 1; // how a Japanese word is spoken: no part of the text
    } else if (this.cell !== null && this.spelled === 0 && (name === 'v' || name === 'f' || name === 't')) {
      this.inside = name;
      this.cell.about = name === 'f' ? attributes : this.cell.about;
    }
  }

  private text(text: string): void {
    if (this.cell === null || this.inside === null) {
      return;
    }
    if (this.inside === 'f') {
      this.cell.formula += text;
    } else {
      this.cell.value += text;
    }
  }

  private close(name: string): void {
    if (name === 'rPh') {
      this.spelled -= 1;
    } else if (name === this.inside) {
      this.inside = null;
    } else if (name === 'c' && this.cell !== null) {
      this.keep(this.cell);
      this.cell = null;
    } else if (name === 'row') {
      this.endRow();
    }
  }

  private keep(cell: Cell): void {
    const formula = this.formulaOf(cell);
    if (cell.value === '' && formula === '') {
      return;
    }
    const { row, column } = cell.place;
    this.last.row = Math.max(this.last.row, row);
    this.last.column = Math.max(this.last.column, column);
    const { from, to } = this.window.range;
    if (this.next === undefined && row >= from.row && row <= to.row && column >= from.column && column <= to.column) {
      const shown = cell.value === '' ? `=${formula}, not calculated yet` : this.shown(cell);
      this.cells.push({ column, text: cut(flat(cell.value === '' ? `(${shown})` : `${shown}${formula === '' ? '' : ` (=${formula})`}`)) });
    }
  }

  private formulaOf({ about, formula, place }: Cell): string {
    const id = about?.['t'] === 'shared' ? about['si'] : undefined;
    const name = `${columnName(place.column)}${place.row}`;
    if (id === undefined) {
      return formula;
    }
    if (formula !== '') {
      this.shared.set(id, new SharedFormula(formula, name));
      return formula;
    }
    return this.shared.get(id)?.for(name) ?? '';
  }

  private shown({ type, value, style }: Cell): string {
    switch (type) {
      case 's':
        return this.book.texts[Number(value)] ?? '';
      case 'b':
        return value === '1' ? 'TRUE' : 'FALSE';
      case 'n':
        return Number.isFinite(Number(value)) ? shownNumber(Number(value), this.book.formatOf(style), this.book.from1904) : value;
      default:
        return value;
    }
  }

  /** Takes the row while there is room; the first one also in part. */
  private endRow(): void {
    if (this.cells.length === 0 || this.next !== undefined) {
      return;
    }
    const { range, chars } = this.window;
    const room = chars - this.rows.reduce((sum, { text }) => sum + text.length + 10, 0);
    const texts = this.cells.map(({ column, text }) => `${columnName(column)}: ${text}`);
    if (texts.join(' | ').length <= room) {
      this.rows.push({ row: this.row, text: texts.join(' | ') });
      return;
    }
    if (this.rows.length > 0) {
      this.next = { row: this.row, column: range.from.column, alone: false };
      return;
    }
    let kept = 1;
    for (let size = texts[0]!.length; kept < texts.length && size + texts[kept]!.length + 3 <= room; kept += 1) {
      size += texts[kept]!.length + 3;
    }
    this.rows.push({ row: this.row, text: texts.slice(0, kept).join(' | ') });
    if (kept < texts.length) {
      this.next = { row: this.row, column: this.cells[kept]!.column, alone: true };
    }
  }
}
