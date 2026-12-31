/** A Word or Excel file as a model reads it. Prompt text. */
import { OFFICE_MAX_BYTES, type OfficeFault, type OfficeReading, type SheetName, type SheetPart } from './types';

const FAULTS: Readonly<Record<OfficeFault, string>> = {
  password: 'is protected with a password, so it cannot be read',
  'old-format': 'is in an old or binary Office format (.doc, .xls, .xlsb), which Drey cannot read. Ask the user to save it as .docx or .xlsx',
  damaged: 'is damaged or no Word or Excel file, so it cannot be read',
  'too-large': `is larger than ${OFFICE_MAX_BYTES / 1024 / 1024} MB and is not opened`,
  unpacks: 'unpacks to far more than its size, as files made to do harm do, so it is not opened',
  'too-hard': 'took too much time or memory to read, so the reading was ended',
  failed: 'could not be read: the program that reads Word and Excel files did not answer',
};

/** Why nothing of the file was read, as the end of a sentence that begins with its name. */
export const officeFaultWords = (fault: OfficeFault): string => FAULTS[fault];

/** `"Costs", "Old" (hidden)`. */
export const sheetNames = (sheets: readonly SheetName[]): string => sheets.map(({ name, hidden }) => `"${name}"${hidden === true ? ' (hidden)' : ''}`).join(', ');

type Sheets = Extract<OfficeReading, { kind: 'sheets' }>;

function sheetText({ name, last, rows, unread }: SheetPart): string {
  const size = last.row === 0 ? 'empty' : `filled to column ${last.column}, row ${last.row}`;
  const beside = unread === undefined ? '' : `; not shown: its ${unread.join(' and ')}`;
  return [`[sheet "${name}": ${size}${beside}]`, ...rows.map(({ row, text }) => `${row} | ${text}`)].join('\n');
}

/** What the last line says of the way on. */
function more({ sheets, read }: Sheets, bySheet: boolean): string {
  const last = read.at(-1);
  if (last?.next !== undefined) {
    return ` It goes on: continue with sheet="${last.name}" and range="${last.next}".`;
  }
  const open = bySheet ? [] : sheets.slice(sheets.findIndex(({ name }) => name === last?.name) + 1);
  return open.length === 0 ? '' : ` Not shown yet: ${sheetNames(open)}. Read one with \`sheet\`.`;
}

/** The rows a workbook was read for; `error`: there is no such sheet or range. */
export function sheetsAnswer(name: string, reading: Sheets, asked: { readonly sheet?: string; readonly range?: string }): { readonly text: string; readonly error?: true } {
  const all = sheetNames(reading.sheets);
  if (reading.missing === 'sheet') {
    return { text: `Error: ${name} has no sheet "${asked.sheet ?? ''}". Its sheets: ${all || 'none'}.`, error: true };
  }
  if (reading.missing === 'range') {
    return { text: `Error: "${asked.range ?? ''}" is no range. Write it like "A1:D50", "5:80" or "C:F".`, error: true };
  }
  return { text: `${reading.read.map(sheetText).join('\n\n')}\n[${name}: ${reading.sheets.length === 1 ? '1 sheet' : `${reading.sheets.length} sheets`}, ${all}.${more(reading, asked.sheet !== undefined)}]` };
}

const ROWS = /^\d+ \| /gm;

/** How many rows of a workbook an answer of {@link sheetsAnswer} shows; null for any other text. */
export const rowsShown = (answer: string): number | null => (/^\[sheet "/m.test(answer) ? (answer.match(ROWS)?.length ?? 0) : null);
