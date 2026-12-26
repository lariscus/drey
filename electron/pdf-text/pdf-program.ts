/**
 * The program that reads one PDF: the bytes come in on its input, the answer goes out as JSON, then it ends.
 * `PdfProgram` starts it with no right to a file but its own and no environment, so a file that breaks out of PDF.js
 * finds nothing. The reading runs on a thread, because a broken file can keep it busy without a pause; the main thread
 * watches time and memory and ends the program when either runs out.
 */
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import type { PdfReading, PdfWindow } from '../../shared/pdf-text';
import { TOO_HARD, type PdfLimits } from './pdf-limits';
import { readPdf } from './read-pdf';

interface Job {
  readonly window: PdfWindow;
  readonly limits: PdfLimits;
}

interface Work {
  readonly bytes: Uint8Array;
  readonly window: PdfWindow;
}

const LOOK_MS = 50;
const MEGABYTE = 1024 * 1024;

/** A file gets no way out: the program needs none, and what PDF.js has to say is not for its output. */
function shutOff(): void {
  for (const name of ['fetch', 'WebSocket', 'EventSource', 'XMLHttpRequest']) {
    Object.defineProperty(globalThis, name, { value: undefined });
  }
  for (const name of ['log', 'warn', 'error', 'info'] as const) {
    console[name] = () => undefined;
  }
}

async function input(): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk as Buffer);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

async function watch({ window, limits }: Job): Promise<void> {
  const giveUp = (): never => process.exit(TOO_HARD);
  const bytes = await input();
  const worker = new Worker(__filename, {
    workerData: { bytes, window } satisfies Work,
    transferList: [bytes.buffer],
    resourceLimits: { maxOldGenerationSizeMb: Math.floor(limits.megabytes / 2) },
  });
  setTimeout(giveUp, limits.ms);
  setInterval(() => process.memoryUsage.rss() > limits.megabytes * MEGABYTE && giveUp(), LOOK_MS);
  worker.on('error', (error: NodeJS.ErrnoException) => (error.code === 'ERR_WORKER_OUT_OF_MEMORY' ? giveUp() : process.exit(1)));
  worker.on('message', (reading: PdfReading) => process.stdout.write(JSON.stringify(reading), () => process.exit(0)));
}

shutOff();
if (isMainThread) {
  void watch(JSON.parse(process.argv[2] ?? '') as Job);
} else {
  const { bytes, window } = workerData as Work;
  void readPdf(bytes, window).then((reading) => parentPort?.postMessage(reading));
}
