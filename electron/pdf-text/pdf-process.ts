/**
 * Reads PDFs in a program of its own, one start for each reading, so that nothing a file does reaches Drey. The program
 * may read its own folder and nothing else, starts no program and no thread, gets none of Drey's environment and compiles
 * no text to code; the network stays open to it. The limits are kept from here where that can be: the clock is Drey's, and
 * V8 ends the program at half the memory. Only the memory beside V8's own is watched by the program itself.
 */
import { spawn, type ChildProcessByStdio } from 'node:child_process';
import path from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { cancelledError } from '../../shared/abort';
import { PDF_MAX_BYTES, type PdfReader, type PdfReading, type PdfSource, type PdfWindow } from '../../shared/pdf-text';
import { PDF_LIMITS, TOO_HARD, type PdfLimits } from './pdf-limits';

/** So many files are read side by side; the others wait. */
const AT_ONCE = 2;

/** More text than this in the pages of one window is no document. */
const ANSWER_MAX = 16 * 1024 * 1024;

/** V8 ends a program whose heap is full with this number on Windows, elsewhere with a signal. */
const HEAP_FULL = 134;
const outOfMemory = (code: number | null, killed: NodeJS.Signals | null): boolean => code === TOO_HARD || code === HEAP_FULL || killed === 'SIGABRT';

/** What the program may do. No thread: one started without these flags would not be bound by them. */
const rightsOf = (script: string): string[] => ['--permission', `--allow-fs-read=${path.dirname(script)}`, '--disallow-code-generation-from-strings'];

/** Windows adds the few names every program gets. */
const bareEnv = (): NodeJS.ProcessEnv => ({ ELECTRON_RUN_AS_NODE: '1', ...(process.env['SystemRoot'] === undefined ? {} : { SystemRoot: process.env['SystemRoot'] }) });

const failed: PdfReading = { kind: 'unreadable', fault: 'failed' };

export class PdfProcess implements PdfReader {
  private running = 0;
  private readonly waiting: (() => void)[] = [];

  /** `script`: the built `pdf-program.js`, where a program can read it by its path. */
  constructor(
    private readonly script: string,
    private readonly limits: PdfLimits = PDF_LIMITS,
  ) {}

  async read(source: PdfSource, window: PdfWindow, signal?: AbortSignal): Promise<PdfReading> {
    await this.turn(signal);
    try {
      // Loaded only now: files that wait take no memory.
      const bytes = typeof source === 'function' ? await source() : source;
      return bytes === null || bytes.byteLength > PDF_MAX_BYTES ? { kind: 'unreadable', fault: 'too-large' } : await this.run(bytes, window, signal);
    } finally {
      this.running -= 1;
      this.waiting.shift()?.();
    }
  }

  /** A place among the {@link AT_ONCE}; a call that is stopped leaves the line. */
  private async turn(signal: AbortSignal | undefined): Promise<void> {
    if (signal?.aborted === true) {
      throw cancelledError();
    }
    while (this.running >= AT_ONCE) {
      await new Promise<void>((resolve, reject) => {
        const go = (): void => {
          signal?.removeEventListener('abort', stop);
          resolve();
        };
        const stop = (): void => {
          this.waiting.splice(this.waiting.indexOf(go), 1);
          reject(cancelledError());
        };
        signal?.addEventListener('abort', stop, { once: true });
        this.waiting.push(go);
      });
    }
    this.running += 1;
  }

  private run(bytes: Uint8Array, window: PdfWindow, signal: AbortSignal | undefined): Promise<PdfReading> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted === true) {
        reject(cancelledError());
        return;
      }
      const child = this.start(window);
      const stop = (): void => void child.kill('SIGKILL');
      signal?.addEventListener('abort', stop, { once: true });
      let ended = false;
      const tooHard = (): void => {
        ended = true;
        stop();
      };
      const clock = setTimeout(tooHard, this.limits.ms);
      const over = (reading: PdfReading): void => {
        clearTimeout(clock);
        signal?.removeEventListener('abort', stop);
        if (signal?.aborted === true) {
          reject(cancelledError());
        } else {
          resolve(reading);
        }
      };
      const said: Buffer[] = [];
      let size = 0;
      child.stdout.on('data', (chunk: Buffer) => {
        size += chunk.length;
        said.push(chunk);
        if (size > ANSWER_MAX) {
          tooHard();
        }
      });
      child.on('error', () => over(failed));
      child.on('close', (code, killed) => over(ended || outOfMemory(code, killed) ? { kind: 'unreadable', fault: 'too-hard' } : code === 0 ? readingOf(Buffer.concat(said)) : failed));
      child.stdin.on('error', () => undefined); // it ended before it had the whole file; its exit says why
      child.stdin.end(bytes);
    });
  }

  private start(window: PdfWindow): ChildProcessByStdio<Writable, Readable, null> {
    const { megabytes } = this.limits;
    const flags = [...rightsOf(this.script), `--max-old-space-size=${Math.floor(megabytes / 2)}`];
    return spawn(process.execPath, [...flags, this.script, JSON.stringify({ window, megabytes })], { env: bareEnv(), windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  }
}

function readingOf(said: Buffer): PdfReading {
  try {
    return JSON.parse(said.toString('utf8')) as PdfReading;
  } catch {
    return failed;
  }
}
