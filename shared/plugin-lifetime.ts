/**
 * What both plugin hosts keep to when a plugin starts and ends, in the main process and in the window: a start has a
 * limit, everything a plugin registered is let go of in one place, and an end is waited for a short while.
 */

/** How long a plugin may take to start, its code loaded included. Far above a slow start on a busy machine. */
export const PLUGIN_START_LIMIT_MS = 30_000;

/** How long the end of the plugins is waited for, all of them together: a quit takes at most this much longer. */
export const PLUGIN_END_LIMIT_MS = 2_000;

export type LetGo = () => void;

/** The registrations of one plugin. An entry leaves when the plugin lets go of it itself, so the list never only grows. */
export class PluginRegistrations {
  private readonly entries = new Set<LetGo>();
  private over = false;

  /**
   * `guard` runs each let-go when the plugin ends, so that one that throws keeps no other from its turn.
   * `late` hears of a registration that came after the end.
   */
  constructor(
    private readonly guard: (letGo: LetGo) => void,
    private readonly late: () => void,
  ) {}

  /** Whether the plugin has ended, or its start was given up: nothing it registers holds any more. */
  get ended(): boolean {
    return this.over;
  }

  /** Notes how to take a registration back; the answer does it once. After the end it is taken back at once. */
  track(letGo: LetGo): LetGo {
    const entry: LetGo = () => {
      if (this.entries.delete(entry)) {
        letGo();
      }
    };
    this.entries.add(entry);
    if (this.over) {
      this.late();
      this.guard(entry);
    }
    return entry;
  }

  /** Whether the plugin may still set something that is taken back by its id (a decoration, a line of the meta bar). */
  allows(): boolean {
    if (this.over) {
      this.late();
    }
    return !this.over;
  }

  /**
   * Starts something the end must stop, but which mostly ends by itself long before (a menu, a dialog) and says so
   * through `ended`. After the end nothing is started.
   */
  untilEnd(start: (ended: () => void) => LetGo): LetGo {
    if (!this.allows()) {
      return () => undefined;
    }
    let stop: LetGo = () => undefined;
    const entry: LetGo = () => stop();
    this.entries.add(entry);
    stop = start(() => this.entries.delete(entry));
    return entry;
  }

  /** Takes everything back, in the order it was registered, and from now on whatever still comes. */
  end(): void {
    this.over = true;
    for (const entry of [...this.entries]) {
      this.guard(entry);
      this.entries.delete(entry);
    }
  }
}

/** The start did not end within its limit. */
export class StartTooLongError extends Error {
  constructor(limitMs: number) {
    super(`its start did not end within ${limitMs / 1000} seconds`);
  }
}

/**
 * Runs `start` and waits for it at most `limitMs`; then it rejects with {@link StartTooLongError}. A start that ends
 * after that is told to `late`, with its error when it failed. `usedMs` is what the plugin took of its limit before.
 */
export function startInTime<T>(start: () => Promise<T>, limitMs: number, late: (error?: unknown) => void, usedMs = 0): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let givenUp = false;
    const timer = setTimeout(() => {
      givenUp = true;
      reject(new StartTooLongError(limitMs));
    }, Math.max(0, limitMs - usedMs));
    start().then(
      (value) => {
        clearTimeout(timer);
        givenUp ? late() : resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        givenUp ? late(error) : reject(error);
      },
    );
  });
}

/**
 * Calls every end, one right after the other, and then waits at most `limitMs` for them together: a call that blocks
 * takes nothing of the others' time. Answers whose end was still running then.
 */
export async function endInTime(ends: ReadonlyMap<string, () => Promise<void>>, limitMs: number): Promise<readonly string[]> {
  const running = new Set(ends.keys());
  const all = Promise.all([...ends].map(([id, end]) => end().finally(() => running.delete(id))));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<void>((resolve) => (timer = setTimeout(resolve, limitMs)));
  await Promise.race([all, limit]);
  clearTimeout(timer);
  return [...running];
}
