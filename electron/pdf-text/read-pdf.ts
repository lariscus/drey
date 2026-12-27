/**
 * The text of some pages of a PDF, read with Mozilla's PDF.js. It runs in the program of its own (`pdf-program.ts`).
 * Only text is asked for: nothing is drawn, no picture is decoded, no font is loaded and no script of the file is run.
 */
import type { PdfFault, PdfPage, PdfReading, PdfWindow } from '../../shared/pdf-text';
import { fieldsOf, type Field } from './page-fields';
import { pageLines, type Piece } from './page-layout';

const TITLE_MAX = 200;

/** Everything a file could have PDF.js load, run or compile is off; it gets bytes and no address of anything. */
const TEXT_ONLY = {
  disableFontFace: true,
  useSystemFonts: false,
  useWorkerFetch: false,
  useWasm: false,
  isOffscreenCanvasSupported: false,
  isImageDecoderSupported: false,
  enableXfa: false,
  maxImageSize: 0,
  verbosity: 0,
} as const;

type Library = typeof import('pdfjs-dist/legacy/build/pdf.mjs', { with: { 'resolution-mode': 'import' } });
type Document = Awaited<ReturnType<Library['getDocument']>['promise']>;
type Page = Awaited<ReturnType<Document['getPage']>>;

async function library(): Promise<Library> {
  // Loaded first, it answers inside this process: PDF.js looks for no file of its own then.
  // @ts-expect-error The package has no types for this half; it only announces itself.
  await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
  return import('pdfjs-dist/legacy/build/pdf.mjs');
}

/** The program can say no more than these; anything else a file brings PDF.js to is damage too. */
const faultOf = (error: unknown): PdfFault => (error instanceof Error && error.name === 'PasswordException' ? 'password' : 'damaged');

type Matrix = readonly [number, number, number, number, number, number];

async function piecesOf(page: Page, [a, b, c, d, e, f]: Matrix): Promise<Piece[]> {
  const { items } = await page.getTextContent();
  return items.flatMap((item) => {
    if (!('str' in item)) {
      return [];
    }
    const [ia, ib, ic, id, ie, ig] = item.transform as [number, number, number, number, number, number];
    const along = [a * ia + c * ib, b * ia + d * ib] as const;
    const up = [a * ic + c * id, b * ic + d * id] as const;
    return [{ text: item.str, x: a * ie + c * ig + e, y: b * ie + d * ig + f, width: item.width, size: Math.hypot(...up) || 1, level: along[0] > 0 && Math.abs(along[1]) < 0.1 * along[0] }];
  });
}

async function filledIn(page: Page, [a, b, c, d, e, f]: Matrix): Promise<Field[]> {
  const annotations = (await page.getAnnotations()) as readonly unknown[];
  return fieldsOf(annotations, (x, y) => [a * x + c * y + e, b * x + d * y + f]);
}

async function readPage(doc: Document, page: number): Promise<PdfPage> {
  try {
    const opened = await doc.getPage(page);
    const matrix = opened.getViewport({ scale: 1 }).transform as unknown as Matrix;
    const { lines, cut } = pageLines(await piecesOf(opened, matrix), await filledIn(opened, matrix));
    opened.cleanup();
    return { page, lines, ...(cut === undefined ? {} : { cut }) };
  } catch {
    return { page, lines: [], damaged: true };
  }
}

async function titleOf(doc: Document): Promise<string | null> {
  const info = await doc.getMetadata().then((told) => told.info as { readonly Title?: unknown }, () => null);
  const title = typeof info?.Title === 'string' ? info.Title : '';
  // Drey sets it in quotes between brackets; it must not end them.
  return title.replace(/[\p{Cc}\p{Cf}\s"[\]]+/gu, ' ').trim().slice(0, TITLE_MAX) || null;
}

/** Tells whether a character table was missing: a font of a Japanese, Chinese or Korean file may name one instead of bringing it. */
function tables(): { readonly factory: new () => { fetch(asked: { readonly kind: string }): Promise<never> }; missed(): boolean } {
  let missed = false;
  class NoTables {
    fetch({ kind }: { readonly kind: string }): Promise<never> {
      missed ||= kind === 'cMapUrl';
      return Promise.reject(new Error('it is not shipped'));
    }
  }
  return { factory: NoTables, missed: () => missed };
}

export async function readPdf(bytes: Uint8Array, window: PdfWindow): Promise<PdfReading> {
  const { getDocument } = await library();
  const { factory, missed } = tables();
  const task = getDocument({ data: bytes, ...TEXT_ONLY, BinaryDataFactory: factory });
  try {
    const doc = await task.promise;
    const read: PdfPage[] = [];
    const end = Math.min(doc.numPages, window.from + window.pages - 1);
    let chars = 0;
    for (let page = window.from; page <= end && chars < window.chars; page += 1) {
      const one = await readPage(doc, page);
      read.push(one);
      chars += one.lines.slice(page === window.from ? (window.line ?? 1) - 1 : 0).reduce((sum, line) => sum + line.length + 1, 0);
    }
    const title = await titleOf(doc);
    return { kind: 'pages', count: doc.numPages, ...(title === null ? {} : { title }), ...(missed() ? { unreadCharacters: true } : {}), read };
  } catch (error) {
    return { kind: 'unreadable', fault: faultOf(error) };
  } finally {
    await task.destroy().catch(() => undefined);
  }
}
