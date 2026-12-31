/**
 * `vault_read` of a Word or Excel file: a document as the Markdown it reads as, line by line like a note, a workbook by
 * its sheets. The gates are those of every file, asked before a byte is read and once more before the file is opened.
 */
import { isExcelPath, isOfficePath, OFFICE_MAX_BYTES, officeFaultWords, sheetsAnswer, type OfficeMaker, type OfficeReader } from '../office-files';
import { bytesOf, NotOpened, openedOr } from './file-bytes';
import type { ScopedVault, ToolScope } from './scope';
import { fail, ok, type McpToolResult, type ToolVault, type VaultToolDeps } from './types';

/** What Word and Excel files are read with, where this host can. */
export interface OfficePort {
  readonly reader: OfficeReader;
  bytes(path: string, vaultId: string): Promise<Uint8Array | null>;
}

export function officePort({ vault, office }: Pick<VaultToolDeps, 'office'> & { readonly vault: ToolVault }): OfficePort | null {
  return office === undefined || vault.readBytes === undefined ? null : { reader: office.reader, bytes: (path, vaultId) => vault.readBytes!(path, vaultId, OFFICE_MAX_BYTES) };
}

/** What new ones are made with; null: this host makes none. */
export const officeMaker = ({ vault, office }: Pick<VaultToolDeps, 'office'> & { readonly vault: ToolVault }): OfficeMaker | null => (vault.createBytes === undefined ? null : (office?.maker ?? null));

/** How a text is shown by its lines (`read.ts`). */
type ShownLines = (text: string) => { readonly text: string } | { readonly error: string };

const words = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() !== '' ? value.trim() : typeof value === 'number' ? String(value) : undefined);

export async function readOffice(
  port: OfficePort,
  scope: ToolScope,
  file: { readonly vault: ScopedVault; readonly path: string; readonly chars: number },
  args: Record<string, unknown>,
  { shownLines, signal }: { readonly shownLines: ShownLines; readonly signal?: AbortSignal },
): Promise<McpToolResult> {
  const { path, chars } = file;
  const [sheet, range] = [words(args['sheet']), words(args['range'])];
  const asked = { ...(sheet === undefined ? {} : { sheet }), ...(range === undefined ? {} : { range }) };
  const reading = await port.reader.read(() => bytesOf(port, scope, file), { ...asked, chars }, signal).catch(openedOr);
  if (reading instanceof NotOpened) {
    return reading.answer;
  }
  switch (reading.kind) {
    case 'unreadable':
      return fail(`Error: ${path} ${officeFaultWords(reading.fault)}.`);
    case 'sheets': {
      const answer = sheetsAnswer(path, reading, asked);
      return answer.error === true ? fail(answer.text) : ok(answer.text);
    }
    case 'word': {
      if (reading.text === '') {
        return ok(`${path} holds no text.`);
      }
      const shown = shownLines(reading.text);
      return 'error' in shown ? fail(shown.error) : ok(shown.text);
    }
  }
}

/** Why a Word or Excel file is not written as text; null: `path` is none, or this host makes none. */
export function notAsText(path: string, maker: OfficeMaker | null): McpToolResult | null {
  if (maker === null || !isOfficePath(path)) {
    return null;
  }
  const tool = isExcelPath(path) ? 'vault_excel_create' : 'vault_word_create';
  return fail(`Error: a Word or Excel file is not changed in place, because it could lose its formatting. Nothing was changed. Tell the user so and offer a new file, made with ${tool}.`);
}
