/**
 * The page of the picture desk: a window nobody sees, in which the file of anybody is decoded and drawn anew. It has no
 * bridge and no network; the main process calls {@link desk} and takes the finished picture.
 */
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { DeskPage, Drawn, DrawnPages, PageFault } from '../../../electron/pictures/desk-page';

/** Good enough for the small print of a screenshot; a picture that is kept loses a little less. */
const QUALITY = 0.85;
const KEPT_QUALITY = 0.92;
/** A PNG with more bytes than this is a photo, and kept as a JPEG. */
const PNG_MOST = 4 * 1024 * 1024;

type Paint = (context: OffscreenCanvasRenderingContext2D, canvas: OffscreenCanvas) => void | Promise<void>;

async function painted(width: number, height: number, paint: Paint, clear = false): Promise<OffscreenCanvas> {
  const canvas = new OffscreenCanvas(width, height);
  // Drawn in this process, not in the one that draws all windows of Drey: a large picture would take its memory there.
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (context === null) {
    throw new Error('no canvas');
  }
  // A JPEG has no transparency: what is clear in the file lies on white.
  if (!clear) {
    context.fillStyle = 'white';
    context.fillRect(0, 0, width, height);
  }
  context.imageSmoothingQuality = 'high';
  await paint(context, canvas);
  return canvas;
}

async function written(canvas: OffscreenCanvas, as: 'image/jpeg' | 'image/png', quality: number): Promise<Drawn> {
  const { width, height } = canvas;
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: as, quality })).arrayBuffer());
  let binary = '';
  for (let at = 0; at < bytes.length; at += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  return { width, height, base64: btoa(binary), ...(as === 'image/png' ? { png: true as const } : {}) };
}

const drawn = async (width: number, height: number, paint: Paint): Promise<Drawn> => written(await painted(width, height, paint), 'image/jpeg', QUALITY);

/** The picture at `/file`, turned as the camera says, which is lost with everything else the file says of itself. */
async function pictureIn(file: Blob, side: number): Promise<{ readonly width: number; readonly height: number; readonly paint: Paint }> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const [width, height] = sized(Math.min(1, side / Math.max(bitmap.width, bitmap.height)), bitmap.width, bitmap.height);
  return { width, height, paint: (context) => context.drawImage(bitmap, 0, 0, width, height) };
}

const sized = (scale: number, ...lengths: [number, number]): [number, number] => lengths.map((length) => Math.max(1, Math.round(length * scale))) as [number, number];

/** Opened only for a PDF: it is large. Named by a variable, so that it stays a file of its own. */
const PDF = '/pdf.js';

/** The folders of what a PDF needs beside itself, and the files of them that were asked for in vain. */
const FOLDERS = { wasmUrl: '/wasm/', cMapUrl: '/cmaps/', standardFontDataUrl: '/fonts/' } as const;
const missing = new Set<string>();

/** Fetches those files for PDF.js, which goes on without one it does not get. */
class OwnFiles {
  async fetch({ kind, filename }: { readonly kind: keyof typeof FOLDERS; readonly filename: string }): Promise<Uint8Array> {
    const answer = await fetch(`${FOLDERS[kind]}${filename}`);
    if (!answer.ok) {
      missing.add(filename);
      throw new Error(`no ${filename}`);
    }
    return new Uint8Array(await answer.arrayBuffer());
  }
}

/** What PDF.js's worker sends of a page: an error it stopped at, or a part of the page, whose `data` ends with its kind and itself. */
interface WorkerWord {
  readonly reason?: { readonly message?: string };
  readonly action?: string;
  readonly data?: unknown;
}

/** A picture that could not be decoded comes as null, a font that could not be read as its error. */
const isBroken = (kind: unknown, part: unknown): boolean => (kind === 'Image' && part === null) || (kind === 'Font' && typeof part === 'object' && part !== null && 'error' in part);

/** What went wrong on the page being drawn. PDF.js itself draws on without it and says nothing. */
let wrong: string | null = null;
function listen({ data: { reason, action, data } }: MessageEvent<WorkerWord>): void {
  if (reason !== undefined) {
    wrong ??= String(reason.message);
  } else if ((action === 'obj' || action === 'commonobj') && Array.isArray(data) && isBroken(data.at(-2), data.at(-1))) {
    wrong ??= 'a font or a picture could not be read';
  }
}

const TOO_LARGE = /exceeded maximum allowed size/;

async function pageDrawn(file: PDFDocumentProxy, number: number, side: number): Promise<Drawn | PageFault> {
  wrong = null;
  try {
    const page = await file.getPage(number);
    const whole = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: side / Math.max(whole.width, whole.height) });
    const [width, height] = sized(1, viewport.width, viewport.height);
    const picture = await drawn(width, height, async (context) => {
      await page.render({ canvasContext: context as unknown as CanvasRenderingContext2D, viewport, canvas: null }).promise;
    });
    page.cleanup();
    if (wrong === null && missing.size === 0) {
      return picture;
    }
  } catch (error) {
    wrong ??= String(error);
  }
  return TOO_LARGE.test(wrong ?? '') ? 'too-large' : 'incomplete';
}

const desk: DeskPage = {
  async picture(side) {
    const { width, height, paint } = await pictureIn(await (await fetch('/file')).blob(), side);
    return drawn(width, height, paint);
  },
  async kept(side) {
    const file = await (await fetch('/file')).blob();
    const { width, height, paint } = await pictureIn(file, side);
    const [first] = new Uint8Array(await file.slice(0, 1).arrayBuffer());
    // A PNG and a GIF are drawings more often than photos: their edges stay sharp, and what is clear stays clear.
    if (first === 0x89 || first === 0x47) {
      const png = await written(await painted(width, height, paint, true), 'image/png', 1);
      if (png.base64.length * 0.75 <= PNG_MOST) {
        return png;
      }
    }
    return written(await painted(width, height, paint), 'image/jpeg', KEPT_QUALITY);
  },
  async pages(from, count, side, most): Promise<DrawnPages> {
    const { getDocument, GlobalWorkerOptions } = (await import(/* a file beside this one */ PDF)) as typeof import('pdfjs-dist');
    const worker = new Worker('/pdf.worker.js', { type: 'module' });
    worker.addEventListener('message', listen);
    GlobalWorkerOptions.workerPort = worker;
    // The decoders of scans are WebAssembly. No script of the file runs.
    // With `stopAtErrors` the worker says what it could not read, and does not leave a gap that looks like an empty place.
    const file = await getDocument({ url: '/file', ...FOLDERS, cMapPacked: true, BinaryDataFactory: OwnFiles, maxImageSize: most, isOffscreenCanvasSupported: false, stopAtErrors: true, enableXfa: false }).promise;
    const pages: Drawn[] = [];
    for (let number = from; number < from + count && number <= file.numPages; number++) {
      const page = await pageDrawn(file, number, side);
      if (typeof page === 'string') {
        return { count: file.numPages, pages, stopped: page };
      }
      pages.push(page);
    }
    return { count: file.numPages, pages };
  },
  async words(text) {
    return drawn(480, 200, (context) => {
      context.fillStyle = 'black';
      context.font = 'bold 120px sans-serif';
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText(text, 240, 100);
    });
  },
};

(globalThis as unknown as { desk: DeskPage }).desk = desk;
