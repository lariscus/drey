/**
 * The page of the picture desk: a window nobody sees, in which the file of anybody is decoded and drawn anew. It has no
 * bridge and no network; the main process calls {@link desk} and takes the finished picture.
 */
import type { DeskPage, Drawn } from '../../../electron/pictures/desk-page';

/** Good enough for the small print of a screenshot. */
const QUALITY = 0.85;

type Paint = (context: OffscreenCanvasRenderingContext2D, canvas: OffscreenCanvas) => void | Promise<void>;

async function drawn(width: number, height: number, paint: Paint): Promise<Drawn> {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (context === null) {
    throw new Error('no canvas');
  }
  // A JPEG has no transparency: what is clear in the file lies on white.
  context.fillStyle = 'white';
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = 'high';
  await paint(context, canvas);
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg', quality: QUALITY })).arrayBuffer());
  let binary = '';
  for (let at = 0; at < bytes.length; at += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  return { width, height, base64: btoa(binary) };
}

const sized = (scale: number, ...lengths: [number, number]): [number, number] => lengths.map((length) => Math.max(1, Math.round(length * scale))) as [number, number];

/** Opened only for a PDF: it is large. Named by a variable, so that it stays a file of its own. */
const PDF = '/pdf.js';

const desk: DeskPage = {
  async picture(side) {
    const file = await (await fetch('/file')).blob();
    // Turned as the camera says, which is lost with everything else the file says of itself.
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const [width, height] = sized(Math.min(1, side / Math.max(bitmap.width, bitmap.height)), bitmap.width, bitmap.height);
    return drawn(width, height, (context) => context.drawImage(bitmap, 0, 0, width, height));
  },
  async pages(from, count, side) {
    const { getDocument, GlobalWorkerOptions } = (await import(/* a file beside this one */ PDF)) as typeof import('pdfjs-dist');
    GlobalWorkerOptions.workerSrc = '/pdf.worker.js';
    // The decoders of scans are WebAssembly. No script of the file runs.
    const file = await getDocument({ url: '/file', wasmUrl: '/wasm/', enableXfa: false }).promise;
    const pages: Drawn[] = [];
    for (let number = from; number < from + count && number <= file.numPages; number++) {
      const page = await file.getPage(number);
      const whole = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: side / Math.max(whole.width, whole.height) });
      const [width, height] = sized(1, viewport.width, viewport.height);
      pages.push(
        await drawn(width, height, async (context) => {
          await page.render({ canvasContext: context as unknown as CanvasRenderingContext2D, viewport, canvas: null }).promise;
        }),
      );
      page.cleanup();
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
