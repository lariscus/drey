/** Word and Excel files as other programs write them, as small as a case needs. */
import { zipOf } from '../shared/node/zip-write';

const RELATION = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const WORD = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const SHEET = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const ROOT = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"';

const relations = (lines: readonly string[]): string => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${lines.join('')}</Relationships>`;
export const relation = (id: string, type: string, target: string, outside = false): string => `<Relationship Id="${id}" Type="${RELATION}/${type}" Target="${target}"${outside ? ' TargetMode="External"' : ''}/>`;

/** A file whose first part is `main`, with the parts as they are given. */
export const officeZip = (main: string, parts: Readonly<Record<string, string | Uint8Array>>): Buffer =>
  zipOf([{ name: '_rels/.rels', data: relations([relation('rId1', 'officeDocument', main)]) }, ...Object.entries(parts).map(([name, data]) => ({ name, data }))]);

export interface SmallWord {
  readonly styles?: string;
  readonly numbering?: string;
  readonly footnotes?: string;
  readonly comments?: string;
  readonly header?: string;
  /** Lines of {@link relation} beside those of the parts. */
  readonly links?: readonly string[];
}

/** `body`: what stands in `w:body`; the parts: what stands in their root. */
export function smallWord(body: string, { links = [], ...parts }: SmallWord = {}): Buffer {
  const given = Object.entries(parts) as [string, string][];
  return officeZip('word/document.xml', {
    'word/document.xml': `<?xml version="1.0"?><w:document ${WORD} ${ROOT}><w:body>${body}<w:sectPr/></w:body></w:document>`,
    'word/_rels/document.xml.rels': relations([...given.map(([name], at) => relation(`part${at}`, name, `${name}.xml`)), ...links]),
    ...Object.fromEntries(given.map(([name, xml]) => [`word/${name}.xml`, `<w:${name} ${WORD} ${ROOT}>${xml}</w:${name}>`])),
  });
}

export interface SmallSheet {
  readonly name: string;
  readonly rows: string;
  readonly hidden?: true;
}

export interface SmallBook {
  readonly texts?: readonly string[];
  readonly styles?: string;
  readonly settings?: string;
}

/** `rows`: what stands in `sheetData`; `texts`: what stands in each shared `si`. */
export function smallBook(sheets: readonly SmallSheet[], { texts = [], styles = '', settings = '' }: SmallBook = {}): Buffer {
  return officeZip('xl/workbook.xml', {
    'xl/workbook.xml': `<workbook ${SHEET} ${ROOT}>${settings}<sheets>${sheets.map(({ name, hidden }, at) => `<sheet name="${name}" sheetId="${at + 1}"${hidden === true ? ' state="hidden"' : ''} r:id="s${at}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': relations([...sheets.map((_, at) => relation(`s${at}`, 'worksheet', `worksheets/sheet${at + 1}.xml`)), relation('t', 'sharedStrings', 'sharedStrings.xml'), relation('y', 'styles', 'styles.xml')]),
    'xl/sharedStrings.xml': `<sst ${SHEET}>${texts.map((text) => `<si>${text}</si>`).join('')}</sst>`,
    'xl/styles.xml': `<styleSheet ${SHEET}>${styles}</styleSheet>`,
    ...Object.fromEntries(sheets.map(({ rows }, at) => [`xl/worksheets/sheet${at + 1}.xml`, `<worksheet ${SHEET}><sheetData>${rows}</sheetData></worksheet>`])),
  });
}
