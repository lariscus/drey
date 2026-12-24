import { BATCH_INTERVAL_MS, BATCH_MAX_SIZE } from '../../shared/protocol';

export interface OutputBatcherOptions {
  readonly flush: (chunk: string) => void;
  readonly intervalMs?: number;
  readonly maxSize?: number;
}

/**
 * Gathers one session's PTY output into frames: the first
 * chunk starts a timer, and the frame goes out when the timer fires or when
 * the gathered text reaches `maxSize`, whichever comes first. Typing echo
 * waits at most one interval; a flood becomes a few large frames instead of
 * thousands of small IPC messages.
 */
export class OutputBatcher {
  private readonly flushTo: (chunk: string) => void;
  private readonly intervalMs: number;
  private readonly maxSize: number;
  private parts: string[] = [];
  private size = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: OutputBatcherOptions) {
    this.flushTo = options.flush;
    this.intervalMs = options.intervalMs ?? BATCH_INTERVAL_MS;
    this.maxSize = options.maxSize ?? BATCH_MAX_SIZE;
  }

  push(chunk: string): void {
    if (chunk.length === 0) {
      return;
    }
    this.parts.push(chunk);
    this.size += chunk.length;
    if (this.size >= this.maxSize) {
      this.flush();
      return;
    }
    if (this.timer === null) {
      this.timer = setTimeout(() => this.flush(), this.intervalMs);
    }
  }

  /** Sends what is gathered now (also before an exit, so no output is lost). */
  flush(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.size === 0) {
      return;
    }
    const frame = this.parts.length === 1 ? this.parts[0] : this.parts.join('');
    this.parts = [];
    this.size = 0;
    this.flushTo(frame);
  }

  get pending(): number {
    return this.size;
  }
}
