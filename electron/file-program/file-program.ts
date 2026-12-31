/**
 * What every program that reads one file does: the bytes come in on its input, the answer goes out as JSON, then it ends.
 * `FileProcess` starts it with no right to a file but those of its own folder, to another program or to a thread, and
 * with no environment. Code that breaks out of the reader therefore finds this one file and nothing else of the user's.
 * The network is not closed to it: Node has no such right to take away here, so it could send that file somewhere, or ask
 * an address of the computer or its network. Everything runs on one thread, because a second one could be started without
 * these limits. `FileProcess` holds the clock; what it cannot see from outside, the memory, is watched here
 * (`memory-watch.ts`).
 */
import { TOO_HARD } from './file-limits';
import { watchMemory } from './memory-watch';

interface Job<Window> {
  readonly window: Window;
  readonly megabytes: number;
}

/** What asks for an address by itself goes, and what a library has to say is not for the output. Tidiness, no lock. */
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

/** Reads the file with `read` and answers. */
export async function answerWith<Window>(read: (bytes: Uint8Array<ArrayBuffer>, window: Window) => unknown): Promise<void> {
  shutOff();
  const { window, megabytes } = JSON.parse(process.argv[2] ?? '') as Job<Window>;
  watchMemory(megabytes, () => process.exit(TOO_HARD));
  const reading = await read(await input(), window);
  process.stdout.write(JSON.stringify(reading), () => process.exit(0));
}
