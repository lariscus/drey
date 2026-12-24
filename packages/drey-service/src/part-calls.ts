export const textOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * How long the shell waits for a part. Generous where programs of its own have to end: handing over, ending and stopping
 * may take half a minute, and a part that is over the limit is a broken one.
 */
export const PART_LIMITS_MS = {
  start: 90_000,
  ready: 30_000,
  tick: 10_000,
  preferences: 10_000,
  canHandOver: 15_000,
  handOver: 120_000,
  takeBack: 90_000,
  endWork: 120_000,
  stop: 120_000,
  control: 120_000,
  choose: 60_000,
  view: 5_000,
} as const;

export type PartCall = keyof typeof PART_LIMITS_MS;
export type PartLimits = Readonly<Record<PartCall, number>>;

export type Answer<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string };

/** `work`, or a rejection once `ms` are over. */
export async function withinLimit<T>(work: Promise<T>, ms: number, late: () => string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(late())), ms);
  });
  try {
    return await Promise.race([work, limit]);
  } finally {
    clearTimeout(timer);
  }
}

/** The shell's calls into the parts: whatever a part does, the caller gets an answer in time, and the log says the rest. */
export class PartCalls {
  /** The looks that failed last time: said once, until they answer again. */
  private readonly failing = new Set<string>();
  /** The parts whose `ready` or `tick` has not come back. */
  private readonly busy = new Set<string>();

  constructor(
    private readonly log: (message: string, level: 'warn' | 'error') => void,
    readonly limits: PartLimits = PART_LIMITS_MS,
  ) {}

  /** An answer the part has at hand; `otherwise` when it throws. */
  look<T>(id: string, what: string, call: () => T, otherwise: (reason: string) => T): T {
    const key = `${id} ${what}`;
    try {
      const answer = call();
      this.failing.delete(key);
      return answer;
    } catch (error) {
      if (!this.failing.has(key)) {
        this.failing.add(key);
        this.log(`${id}: ${what} failed: ${textOf(error)}`, 'error');
      }
      return otherwise(textOf(error));
    }
  }

  /** Something the part does; the reason when it fails or is not done within the limit. */
  async ask<T>(id: string, what: PartCall, call: () => Promise<T> | undefined): Promise<Answer<T | undefined>> {
    const answer = await this.answer(what, call);
    if (!answer.ok) {
      this.log(`${id}: ${what} failed: ${answer.error}`, 'warn');
    }
    return answer;
  }

  private async answer<T>(what: PartCall, call: () => Promise<T> | undefined): Promise<Answer<T | undefined>> {
    const ms = this.limits[what];
    try {
      return { ok: true, value: await withinLimit((async () => call())(), ms, () => `no answer within ${ms / 1000} s`) };
    } catch (error) {
      return { ok: false, error: textOf(error) };
    }
  }

  /** {@link ask}, left out while the part is still busy with the last one. */
  async askWhenFree(id: string, what: 'ready' | 'tick', call: () => Promise<void> | undefined): Promise<void> {
    if (this.busy.has(id)) {
      return;
    }
    this.busy.add(id);
    const work = (async () => call())();
    void work.catch(() => undefined).then(() => this.busy.delete(id));
    await this.ask(id, what, () => work);
  }
}
