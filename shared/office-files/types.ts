/** What is asked of a Word or Excel file and what comes back, between those who read and write one (`electron/office-read/`, `electron/office-write/`) and those who tell a model of it. */

/** What is wanted of a workbook; a Word document always comes whole. */
export interface OfficeWindow {
  /** The name of a sheet, or its place counted from 1. Absent: from the first sheet on. */
  readonly sheet?: string;
  /** `A1:D50`, `5:80`, `C:F` or `B7` of that sheet. */
  readonly range?: string;
  /** Rows come until this many characters are there. */
  readonly chars: number;
}

/**
 * Why nothing of a file can be read. `old-format`: .doc, .xls and .xlsb hold no XML; `unpacks`: what it unpacks to is
 * over the limit; `too-hard`: it took more time or memory than a file may.
 */
export type OfficeFault = 'password' | 'old-format' | 'damaged' | 'too-large' | 'unpacks' | 'too-hard' | 'failed';

export interface SheetName {
  readonly name: string;
  /** Its tab is not shown in Excel. */
  readonly hidden?: true;
}

export interface SheetRow {
  readonly row: number;
  /** Its cells that hold something, each with the letters of its column. */
  readonly text: string;
}

export interface SheetPart {
  readonly name: string;
  /** The last row and column that hold something; row 0: the sheet is empty. */
  readonly last: { readonly row: number; readonly column: string };
  readonly rows: readonly SheetRow[];
  /** The range that goes on where the rows stopped for want of room. */
  readonly next?: string;
  /** What the sheet holds beside its cells and is not read: `comments`, `charts or pictures`. */
  readonly unread?: readonly string[];
}

export type OfficeReading =
  | {
      readonly kind: 'word';
      readonly title?: string;
      /** The document as Markdown. */
      readonly text: string;
      readonly comments: number;
      /** Passages that are inserted, deleted or moved and not accepted yet. */
      readonly changes: number;
    }
  | { readonly kind: 'sheets'; readonly title?: string; readonly sheets: readonly SheetName[]; readonly read: readonly SheetPart[]; /** Why nothing is in `read`. */ readonly missing?: 'sheet' | 'range' }
  | { readonly kind: 'unreadable'; readonly fault: OfficeFault };

/** The file, or how to load it: asked for only when its turn has come. Null: it is larger than {@link OFFICE_MAX_BYTES}. */
export type OfficeSource = Uint8Array | (() => Promise<Uint8Array | null>);

/** Reads a Word or Excel file. The bytes are hostile. Rejects only when `signal` ended it, or as the source does. */
export interface OfficeReader {
  read(source: OfficeSource, window: OfficeWindow, signal?: AbortSignal): Promise<OfficeReading>;
}

/** What one cell of a new sheet holds; null: nothing. A text that begins with `=` is a formula. */
export type NewCell = string | number | boolean | null;

export interface NewSheet {
  readonly name: string;
  readonly rows: readonly (readonly NewCell[])[];
  /** The number format of each column, in Excel's own notation; empty: as Excel shows it by itself. */
  readonly formats?: readonly string[];
}

export interface NewWord {
  readonly markdown: string;
  readonly title: string;
  /** The bytes of a picture by its address in the Markdown; null: it cannot be had. */
  picture(address: string): Promise<Uint8Array | null>;
}

/** A file made anew; `left`: what of the source stands in it as text or not at all. */
export interface MadeOffice {
  readonly bytes: Uint8Array;
  readonly left: readonly string[];
}

/** Makes new Word and Excel files. */
export interface OfficeMaker {
  word(document: NewWord): Promise<MadeOffice>;
  /** `mistake`: what of the sheets Excel would not open, as a sentence the model can act on. */
  excel(sheets: readonly NewSheet[], title: string): MadeOffice | { readonly mistake: string };
}

/** The largest file that is opened: the one of a PDF. */
export const OFFICE_MAX_BYTES = 50 * 1024 * 1024;

const WORD = /\.(?:docx|docm|dotx|doc|dot)$/i;
const EXCEL = /\.(?:xlsx|xlsm|xltx|xlsb|xls|xlt)$/i;

export const isWordPath = (path: string): boolean => WORD.test(path);
export const isExcelPath = (path: string): boolean => EXCEL.test(path);
/** Word and Excel files, those of the old formats too: opened, they are told apart by what is in them. */
export const isOfficePath = (path: string): boolean => isWordPath(path) || isExcelPath(path);

/** Their endings, for a file dialog. */
export const OFFICE_ENDINGS: readonly string[] = ['docx', 'docm', 'dotx', 'doc', 'dot', 'xlsx', 'xlsm', 'xltx', 'xlsb', 'xls', 'xlt'];
