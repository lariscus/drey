/**
 * The program that reads one PDF: the bytes come in on its input, the answer goes out as JSON, then it ends.
 * `PdfProcess` starts it with no right to a file but those of its own folder, to another program or to a thread, and
 * with no environment. Code that breaks out of PDF.js therefore finds this one PDF and nothing else of the user's. The
 * network is not closed to it: Node has no such right to take away here, so it could send that PDF somewhere, or ask an
 * address of the computer or its network. Everything runs on one thread, because a second one could be started without
 * these limits. `PdfProcess` holds the clock; what it cannot see from outside, the memory, is watched here
 * (`memory-watch.ts`).
 */
import type { PdfWindow } from '../../shared/pdf-text';
import { watchMemory } from './memory-watch';
import { TOO_HARD } from './pdf-limits';
import { readPdf } from './read-pdf';

interface Job {
  readonly window: PdfWindow;
  readonly megabytes: number;
}

/** What asks for an address by itself goes, and what PDF.js has to say is not for the output. Tidiness, no lock. */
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

async function answer({ window, megabytes }: Job): Promise<void> {
  watchMemory(megabytes, () => process.exit(TOO_HARD));
  const reading = await readPdf(await input(), window);
  process.stdout.write(JSON.stringify(reading), () => process.exit(0));
}

shutOff();
void answer(JSON.parse(process.argv[2] ?? '') as Job);
