/** A workbook: its sheets by name, and the rows of those that are asked for. */
import { type CellRange, LAST_COLUMN, LAST_ROW, type OfficeReading, type OfficeWindow, rangeOf, type SheetName, type SheetPart } from '../../shared/office-files';
import type { OfficePackage, Relation } from './office-package';
import { SheetRows, type Workbook } from './sheet-rows';
import { formatsOf } from './sheet-styles';
import { childOf, childrenOf, nodesOf, readXml, type XmlNode } from './xml';

type Sheets = Omit<Extract<OfficeReading, { kind: 'sheets' }>, 'kind' | 'title'>;

interface Sheet extends SheetName {
  readonly part: string | undefined;
}

const EVERYTHING: CellRange = { from: { row: 1, column: 1 }, to: { row: LAST_ROW, column: LAST_COLUMN } };

/** What a sheet can hold beside its cells, by the part it leads to. */
const BESIDE: Readonly<Record<string, string>> = { comments: 'comments', threadedComment: 'comments', drawing: 'charts or pictures' };

/** The texts cells share; how a Japanese word is spoken is no part of one. */
function sharedTexts(xml: string | null): string[] {
  const texts: string[] = [];
  let text = '';
  let spelled = 0;
  let inside = false;
  readXml(xml ?? '', {
    open(name) {
      text = name === 'si' ? '' : text;
      spelled += name === 'rPh' ? 1 : 0;
      inside = name === 't' && spelled === 0;
    },
    text: (more) => void (text += inside ? more : ''),
    close(name) {
      inside = false;
      spelled -= name === 'rPh' ? 1 : 0;
      if (name === 'si') {
        texts.push(text);
      }
    },
  });
  return texts;
}

function workbookOf(file: OfficePackage, relations: ReadonlyMap<string, Relation>, root: XmlNode): Workbook {
  const texts = [...relations.values()].find(({ type }) => type === 'sharedStrings');
  return {
    texts: texts === undefined ? [] : sharedTexts(file.xml(texts.target)),
    formatOf: formatsOf(nodesOf(file.related(relations, 'styles') ?? undefined)[0]),
    from1904: ['1', 'true'].includes(childOf(root, 'workbookPr')?.attributes['date1904'] ?? ''),
  };
}

/** The sheet of that name, else the one at that place. */
function sheetAsked(sheets: readonly Sheet[], asked: string): Sheet | undefined {
  const name = asked.trim().toLowerCase();
  return sheets.find((sheet) => sheet.name.toLowerCase() === name) ?? (/^\d+$/.test(name) ? sheets[Number(name) - 1] : undefined);
}

/** A name on one line that ends no mark of Drey's: Excel allows neither `[` nor `]` in one. */
const safeName = (name: string): string => name.replace(/[\p{Cc}\p{Cf}"[\]]+/gu, ' ');

const sizeOf = ({ rows }: SheetPart): number => rows.reduce((sum, { text }) => sum + text.length + 10, 60);

export function readSheets(file: OfficePackage, { part, workbook }: { readonly part: string; readonly workbook: XmlNode }, window: OfficeWindow): Sheets {
  const relations = file.relations(part);
  const all: Sheet[] = childrenOf(childOf(workbook, 'sheets'), 'sheet').map(({ attributes }) => ({
    name: safeName(attributes['name'] ?? ''),
    part: relations.get(attributes['id'] ?? '')?.target,
    ...(attributes['state'] === undefined || attributes['state'] === 'visible' ? {} : { hidden: true as const }),
  }));
  const sheets = all.map(({ part: _part, ...name }) => name);
  const asked = window.sheet === undefined ? all[0] : sheetAsked(all, window.sheet);
  const range = window.range === undefined ? EVERYTHING : rangeOf(window.range);
  if (asked === undefined || range === null) {
    return { sheets, read: [], missing: asked === undefined ? 'sheet' : 'range' };
  }
  const book = workbookOf(file, relations, workbook);
  const read: SheetPart[] = [];
  let room = window.chars;
  for (const sheet of window.sheet === undefined && window.range === undefined ? all : [asked]) {
    const one = readSheet(file, sheet, { book, range, chars: room });
    // A sheet that has no room for its first row whole is left for the next answer.
    if (read.length > 0 && one.next !== undefined && one.rows.length < 2) {
      break;
    }
    read.push(one);
    room -= sizeOf(one);
    if (one.next !== undefined || room <= 0) {
      break;
    }
  }
  return { sheets, read };
}

function readSheet(file: OfficePackage, { name, part }: Sheet, { book, range, chars }: { readonly book: Workbook; readonly range: CellRange; readonly chars: number }): SheetPart {
  const xml = part === undefined ? null : file.xml(part);
  const beside = part === undefined ? [] : [...new Set([...file.relations(part).values()].flatMap(({ type }) => BESIDE[type] ?? []))];
  return { name, ...new SheetRows(book, { range, chars }).read(xml ?? ''), ...(beside.length === 0 ? {} : { unread: beside }) };
}
