import path from 'node:path';
import { Worker } from 'node:worker_threads';
import type { ListedArchive } from '../listening/recognition-list';

export interface UnpackTask {
  readonly archive: ListedArchive;
  /** The packed file, already checked. */
  readonly from: string;
  readonly folder: string;
}

export type UnpackWord = { readonly wrote: number } | { readonly end: { readonly message: string; readonly code?: string } | null };

/** Unpacks in a thread of its own; `signal` ends it at once. */
export function unpackInThread(task: UnpackTask, wrote: (bytes: number) => void, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, 'unpack-worker.js'), { workerData: task });
    let end = (): void => reject(new Error('unpacking ended early'));
    const stop = (): void => {
      end = () => reject(signal.reason as Error);
      void worker.terminate();
    };
    signal.addEventListener('abort', stop, { once: true });
    worker.on('message', (word: UnpackWord) => {
      if ('wrote' in word) {
        wrote(word.wrote);
      } else {
        end = word.end === null ? resolve : () => reject(Object.assign(new Error(word.end!.message), { code: word.end!.code }));
      }
    });
    worker.on('error', (error) => (end = () => reject(error)));
    // Only now has the thread let go of its files.
    worker.on('exit', () => {
      signal.removeEventListener('abort', stop);
      end();
    });
  });
}
