/**
 * `vault_read` of a PDF: its text page by page. The gates are those of every file and are the caller's before a byte is
 * read; here they are asked once more before the file is opened, because the way to it may have become a link.
 */
import { isLinkedFileRefusal } from '../../packages/workspace/src/deny/linked-file';
import { PDF_MAX_BYTES, pdfAnswer, pdfWindow, type PdfReader } from '../pdf-text';
import type { ScopedVault, ToolScope } from './scope';
import { fail, ok, refuse, type McpToolResult, type ToolVault } from './types';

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

const missing = (error: unknown): boolean => ['ENOENT', 'ENOTDIR', 'EISDIR'].includes((error as { code?: string } | null)?.code ?? '');

/** The file was not opened; `answer` says why. */
class NotOpened extends Error {
  constructor(readonly answer: McpToolResult) {
    super('not opened');
  }
}

/** The file's bytes, asked for once more whether it may be read; rejects with {@link NotOpened}. */
async function bytesOf(port: PdfPort, scope: ToolScope, { vault, path }: { readonly vault: ScopedVault; readonly path: string }): Promise<Uint8Array | null> {
  const bytes = await port.bytes(path, vault.id).catch((error: unknown) => {
    if (missing(error)) {
      return undefined;
    }
    if (isLinkedFileRefusal(error)) {
      return error;
    }
    throw error;
  });
  const moved = await scope.readRefusal(vault.id, path);
  if (moved !== null) {
    throw new NotOpened(refuse(moved));
  }
  if (isLinkedFileRefusal(bytes)) {
    throw new NotOpened(refuse(`Error: ${path} is not read: ${bytes.message}.`));
  }
  if (bytes === undefined) {
    throw new NotOpened(fail(`Error: there is no file "${path}" in ${vault.name}. Check the path with vault_list: paths are vault-relative and include the folder.`));
  }
  return bytes;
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
  const reading = await port.reader.read(() => bytesOf(port, scope, file), window, signal).catch((error: unknown) => {
    if (error instanceof NotOpened) {
      return error;
    }
    throw error;
  });
  if (reading instanceof NotOpened) {
    return reading.answer;
  }
  const answer = pdfAnswer(path, reading, window, ARGUMENTS);
  return answer.error === true ? fail(answer.text) : ok(answer.text);
}
