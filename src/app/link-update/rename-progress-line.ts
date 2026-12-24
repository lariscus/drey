import { signal } from '@angular/core';
import type { RenameLinksProgress } from '../../../shared/ipc-api';

/** How long a rename may run before its line shows (req-792): a rename that answers at once shows nothing. */
export const RENAME_LINE_DELAY_MS = 300;

/** The timer pair the line uses; a spec hands in fake ones. */
export interface LineTimers {
  set(run: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

const REAL_TIMERS: LineTimers = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/**
 * The quiet line of a rename that takes a while (req-792): one operation
 * at a time, its progress pushes kept, and `shown` set only once the
 * operation has run {@link RENAME_LINE_DELAY_MS} and a count has arrived.
 * `end` hides it at once.
 */
export class RenameProgressLine {
  readonly shown = signal<RenameLinksProgress | null>(null);
  private opId: string | null = null;
  private latest: RenameLinksProgress | null = null;
  private visible = false;
  private timer: unknown = null;

  constructor(
    private readonly delayMs: number = RENAME_LINE_DELAY_MS,
    private readonly timers: LineTimers = REAL_TIMERS,
  ) {}

  /** The operation now running, or null. */
  current(): string | null {
    return this.opId;
  }

  begin(opId: string): void {
    this.end();
    this.opId = opId;
    this.timer = this.timers.set(() => {
      this.timer = null;
      this.visible = true;
      this.shown.set(this.latest);
    }, this.delayMs);
  }

  push(progress: RenameLinksProgress): void {
    if (progress.opId !== this.opId) {
      return;
    }
    this.latest = progress;
    if (this.visible) {
      this.shown.set(progress);
    }
  }

  end(): void {
    if (this.timer !== null) {
      this.timers.clear(this.timer);
      this.timer = null;
    }
    this.opId = null;
    this.latest = null;
    this.visible = false;
    this.shown.set(null);
  }
}
