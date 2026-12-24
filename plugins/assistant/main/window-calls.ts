/**
 * Tool calls that wait for the desk's window: the call goes out with an id, the window's answer names it. A call waits
 * as long as its turn does, so two things end it besides its answer: Stop (the turn's signal) and a window that starts
 * over and has forgotten every call it got.
 */
import { raceSignal } from '../../../shared/vault-tools/write-context';

export class WindowCalls<TAnswer> {
  private readonly waiting = new Map<string, (answer: TAnswer) => void>();
  private next = 0;

  constructor(
    private readonly prefix: string,
    private readonly lost: TAnswer,
  ) {}

  /** Sends one call and waits for its answer; rejects like a cancelled generation when `signal` ends the turn. */
  async ask(send: (id: string) => void, signal?: AbortSignal): Promise<TAnswer> {
    const id = `${this.prefix}-${++this.next}`;
    try {
      return await raceSignal(
        new Promise<TAnswer>((resolve) => {
          if (signal?.aborted === true) {
            return;
          }
          this.waiting.set(id, resolve);
          send(id);
        }),
        signal,
      );
    } finally {
      this.waiting.delete(id);
    }
  }

  /** The call an answer names, taken off the list; undefined for an unknown one. */
  take(id: unknown): ((answer: TAnswer) => void) | undefined {
    const resolve = typeof id === 'string' ? this.waiting.get(id) : undefined;
    if (resolve !== undefined) {
      this.waiting.delete(id as string);
    }
    return resolve;
  }

  /** The window started over: nobody answers what waits. */
  windowStarted(): void {
    const waiting = [...this.waiting.values()];
    this.waiting.clear();
    for (const resolve of waiting) {
      resolve(this.lost);
    }
  }
}
