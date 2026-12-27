/** A PDF behind an address, as `web_fetch` answers it: the text of its pages, read by the host's `PdfReader`. */
import type { ToolSpec } from '../../../shared/llm';
import { pdfAnswer, pdfWindow, type PdfReader } from '../../../shared/pdf-text';

/** Papers with many pictures come near it; the whole file has to be here before its first page can be read. */
const PDF_FETCH_MAX = 25 * 1024 * 1024;
const ARGUMENTS = { page: 'startPage', line: 'startLine' } as const;

/** `spec` of `web_fetch` for a host that reads PDFs. */
export function withPdf(spec: ToolSpec): ToolSpec {
  const { parameters } = spec;
  return {
    ...spec,
    description:
      `${spec.description} A PDF comes back as the text of its pages, each under its \`[page N]\`: the last line says how many pages it has ` +
      'and which `startPage` continues it. Its pictures are not read.',
    parameters: {
      ...parameters,
      properties: {
        ...parameters.properties,
        startPage: { type: 'number', description: 'Only for a PDF: first page to return, 1-based. Default 1.' },
        startLine: { type: 'number', description: 'Only for a PDF: first line of `startPage` to return, 1-based. Default 1.' },
      },
    },
  };
}

export interface PdfPageRun {
  readonly reader: PdfReader;
  readonly args: Record<string, unknown>;
  readonly chars: number;
  /** Ends the reading of the file; its fetch has a time limit of its own. */
  readonly signal: AbortSignal | undefined;
}

/** Null: the response is no PDF, and nothing of it was read. */
export async function pdfPage(response: Response, from: URL, run: PdfPageRun): Promise<string | null> {
  if (!isPdf(response, from)) {
    return null;
  }
  const bytes = await wholeBody(response);
  if (bytes === null) {
    return `Error: ${from.href} is a PDF larger than ${PDF_FETCH_MAX / 1024 / 1024} MB and is not opened.`;
  }
  const window = pdfWindow({ page: run.args['startPage'], line: run.args['startLine'] }, run.chars);
  return pdfAnswer(from.href, await run.reader.read(bytes, window, run.signal), window, ARGUMENTS).text;
}

/** By its type; a server that only says "a file" is believed by the name it gives it. */
function isPdf(response: Response, from: URL): boolean {
  const type = (response.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (type === 'application/pdf' || type === 'application/x-pdf') {
    return true;
  }
  const named = /\.pdf$/i.test(from.pathname) || /filename[^;]*\.pdf\b/i.test(response.headers.get('content-disposition') ?? '');
  return named && ['', 'application/octet-stream', 'binary/octet-stream', 'application/force-download', 'application/download'].includes(type);
}

/** Null when it is larger than {@link PDF_FETCH_MAX}. */
async function wholeBody(response: Response): Promise<Uint8Array | null> {
  const reader = response.body?.getReader();
  if (reader === undefined) {
    return new Uint8Array();
  }
  const chunks: Uint8Array[] = [];
  let total = Number(response.headers.get('content-length') ?? 0);
  total = total > PDF_FETCH_MAX ? total : 0;
  while (total <= PDF_FETCH_MAX) {
    const { done, value } = await reader.read();
    if (done || value === undefined) {
      return Buffer.concat(chunks);
    }
    chunks.push(value);
    total += value.byteLength;
  }
  void reader.cancel().catch(() => undefined);
  return null;
}
