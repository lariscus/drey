/**
 * `vault_read` of a PDF: its text page by page. The gates are those of every file and are the caller's before a byte is
 * read; here they are asked once more before the file is opened, because the way to it may have become a link.
 */
import { PDF_MAX_BYTES, pdfAnswer, pdfWindow, type PdfReader } from '../pdf-text';
import { bytesOf, NotOpened, openedOr } from './file-bytes';
import type { ScopedVault, ToolScope } from './scope';
import { fail, ok, type McpToolResult, type ToolVault } from './types';

const ARGUMENTS = { page: 'start_page', line: 'start_line' } as const;

/** What a PDF is read with, where this host can. */
export interface PdfPort {
  readonly reader: PdfReader;
  bytes(path: string, vaultId: string): Promise<Uint8Array | null>;
}

export function pdfPort(deps: { readonly vault: ToolVault; readonly pdf?: PdfReader }): PdfPort | null {
  const { vault, pdf } = deps;
  return pdf === undefined || vault.readBytes === undefined ? null : { reader: pdf, bytes: (path, vaultId) => vault.readBytes!(path, vaultId, PDF_MAX_BYTES) };
}

export async function readPdf(
  port: PdfPort,
  scope: ToolScope,
  file: { readonly vault: ScopedVault; readonly path: string; readonly chars: number },
  args: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<McpToolResult> {
  const { path, chars } = file;
  if (typeof args['heading'] === 'string' && args['heading'].trim() !== '') {
    return fail(`Error: ${path} is a PDF and has no headings to read by. Pass start_page instead.`);
  }
  const window = pdfWindow({ page: args['start_page'], pages: args['page_count'], line: args['start_line'] }, chars);
  const reading = await port.reader.read(() => bytesOf(port, scope, file), window, signal).catch(openedOr);
  if (reading instanceof NotOpened) {
    return reading.answer;
  }
  const answer = pdfAnswer(path, reading, window, scope.looks ? { ...ARGUMENTS, look: 'vault_look' } : ARGUMENTS);
  return answer.error === true ? fail(answer.text) : ok(answer.text);
}
