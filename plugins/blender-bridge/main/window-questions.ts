/**
 * The questions the main side puts to the window (an approval, a ticket hand-over), answered by id. No time limit: a
 * question the owner can see waits for him (ADR-0014). One he can no longer see (the window closed, reloaded or
 * crashed, or the plugin stopped in it) is answered with null at once, which every caller reads as refused, so no
 * turn waits for an answer that cannot come. One whose turn was stopped goes out of the window and rejects as the
 * cancelled turn: nobody declined anything.
 */
import { randomUUID } from 'node:crypto';
import type { BrowserWindow } from 'electron';
import { cancelledError } from '../../../shared/abort';

export interface QuestionPorts {
  emit(event: string, data: unknown): void;
  /** Calls `gone` when the window that shows the questions goes; null when there is none. Answers how to stop watching. */
  watchWindow(gone: () => void): (() => void) | null;
}

export class WindowQuestions {
  private readonly open = new Map<string, (value: unknown) => void>();
  /** The plugin's window half stopped; main keeps running without it. */
  private stopped = false;

  constructor(private readonly ports: QuestionPorts) {}

  /** Resolves with the window's answer; null when nobody can give one, or for one that is not `known` for this question. `signal`: the turn that asks. */
  ask<T>(event: string, data: Readonly<Record<string, unknown>>, known: readonly T[], signal?: AbortSignal): Promise<T | null> {
    if (signal?.aborted === true) {
      return Promise.reject(cancelledError());
    }
    if (this.stopped) {
      return Promise.resolve(null);
    }
    const id = randomUUID();
    return new Promise<T | null>((resolve, reject) => {
      const unwatch = this.ports.watchWindow(() => this.answer(id, null));
      if (unwatch === null) {
        resolve(null);
        return;
      }
      const stopped = (): void => {
        this.open.delete(id);
        unwatch();
        this.ports.emit('withdrawn', { id });
        reject(cancelledError());
      };
      signal?.addEventListener('abort', stopped, { once: true });
      this.open.set(id, (value) => {
        signal?.removeEventListener('abort', stopped);
        unwatch();
        resolve(known.find((answer) => answer === value) ?? null);
      });
      this.ports.emit(event, { id, ...data });
    });
  }

  answer(id: string, value: unknown): void {
    const settle = this.open.get(id);
    this.open.delete(id);
    settle?.(value);
  }

  /** The window half started: a question of an earlier one is on no screen any more. */
  windowReady(): void {
    this.stopped = false;
    this.refuseAll();
  }

  windowGone(): void {
    this.stopped = true;
    this.refuseAll();
  }

  private refuseAll(): void {
    for (const id of [...this.open.keys()]) {
      this.answer(id, null);
    }
  }
}

const GONE_EVENTS = ['destroyed', 'render-process-gone', 'did-navigate'] as const;

/** {@link QuestionPorts.watchWindow} for a window: closed, crashed, or loaded anew. */
export function watchWindow(win: BrowserWindow | null, gone: () => void): (() => void) | null {
  if (win === null || win.isDestroyed() || win.webContents.isCrashed()) {
    return null;
  }
  const contents = win.webContents as unknown as NodeJS.EventEmitter;
  GONE_EVENTS.forEach((event) => contents.on(event, gone));
  return () => GONE_EVENTS.forEach((event) => contents.removeListener(event, gone));
}
