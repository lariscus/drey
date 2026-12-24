/** Runs `task` once things are quiet for `delayMs`, and at the latest `maxWaitMs` after the first request. */
export class DebouncedTask {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private since: number | null = null;

  constructor(
    private readonly task: () => void,
    private readonly delayMs: number,
    private readonly maxWaitMs: number,
  ) {}

  schedule(): void {
    const now = Date.now();
    this.since ??= now;
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
    const wait = Math.max(0, Math.min(this.delayMs, this.since + this.maxWaitMs - now));
    this.timer = setTimeout(() => {
      this.cancel();
      this.task();
    }, wait);
  }

  /** Drops the pending run: the caller does the work now, or it is not needed any more. */
  cancel(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
    this.timer = null;
    this.since = null;
  }
}
