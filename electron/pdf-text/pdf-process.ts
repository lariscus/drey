/**
 * Reads PDFs in a program of its own, one start for each reading, so that nothing a file does reaches Drey. The program
 * may read its own file and nothing else, starts nothing, gets none of Drey's environment and compiles no text to code.
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { cancelledError } from '../../shared/abort';
import { PDF_MAX_BYTES, type PdfReader, type PdfReading, type PdfWindow } from '../../shared/pdf-text';
import { PDF_LIMITS, TOO_HARD, type PdfLimits } from './pdf-limits';

/** So many files are read side by side; the others wait. */
const AT_ONCE = 2;

/** More text than this in the pages of one window is no document. */
const ANSWER_MAX = 16 * 1024 * 1024;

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

  async read(bytes: Uint8Array, window: PdfWindow, signal?: AbortSignal): Promise<PdfReading> {
    if (bytes.byteLength > PDF_MAX_BYTES) {
      return { kind: 'unreadable', fault: 'too-large' };
    }
    await this.turn(signal);
    try {
      return await this.run(bytes, window, signal);
    } finally {
      this.running -= 1;
      this.waiting.shift()?.();
    }
  }

  /** A place among the {@link AT_ONCE}; a call that is stopped leaves the line. */
  private async turn(signal: AbortSignal | undefined): Promise<void> {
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
      const rights = ['--permission', '--allow-worker', `--allow-fs-read=${path.dirname(this.script)}`, '--disallow-code-generation-from-strings'];
      const child = spawn(process.execPath, [...rights, this.script, JSON.stringify({ window, limits: this.limits })], { env: bareEnv(), windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
      const stop = (): void => void child.kill('SIGKILL');
      signal?.addEventListener('abort', stop, { once: true });
      const over = (reading: PdfReading): void => {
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
        if (size > ANSWER_MAX) {
          stop();
        } else {
          said.push(chunk);
        }
      });
      child.on('error', () => over(failed));
      child.on('close', (code) => over(size > ANSWER_MAX || code === TOO_HARD ? { kind: 'unreadable', fault: 'too-hard' } : code === 0 ? readingOf(Buffer.concat(said)) : failed));
      child.stdin.on('error', () => undefined); // it ended before it had the whole file; its exit says why
      child.stdin.end(bytes);
    });
  }
}

function readingOf(said: Buffer): PdfReading {
  try {
    return JSON.parse(said.toString('utf8')) as PdfReading;
  } catch {
    return failed;
  }
}
