/**
 * The one way Drey asks a plugin about its documents (ADR-0163). Whatever comes back is checked and copied, a plugin
 * that hangs is left after a while, and what goes wrong is written into the log for the user. No word of the plugin's
 * about it reaches a program: it may quote what the user has not sent.
 */
import { cancelledError } from '../abort';

/** A plugin only looks up what it holds; one that takes longer hangs. */
export const PLUGIN_LIMIT_MS = 10_000;

/** What a plugin answered, checked; `null`: it threw, hung, or answered in another form. */
export type Asked<T> = { readonly answer: T } | null;

export interface PluginQuestion<T> {
  /** What is asked, for the log. */
  readonly what: string;
  /** Gets the signal that ends the question: the caller gave up, or the time is over. */
  readonly ask: (signal: AbortSignal) => unknown;
  /** Copies the answer into its checked form; throws when it has another one. */
  readonly check: (answer: unknown) => T;
  /** The question ended before the plugin did: `settled` ends when the plugin does, if ever. */
  readonly onLate?: (settled: Promise<void>) => void;
}

export class PluginGuard {
  constructor(
    private readonly log: (message: string) => void,
    private readonly limitMs: number = PLUGIN_LIMIT_MS,
  ) {}

  /** Rejects only when the caller gave up (`signal`), as every cancelled tool call does. */
  async ask<T>(plugin: string, { what, ask, check, onLate }: PluginQuestion<T>, signal?: AbortSignal): Promise<Asked<T>> {
    const own = new AbortController();
    let settled: Promise<void> | null = null;
    let isSettled = false;
    let end = (): void => undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ended = new Promise<never>((_resolve, reject) => {
      end = () => reject(cancelledError());
      timer = setTimeout(() => reject(new Error(`no answer within ${this.limitMs} ms`)), this.limitMs);
    });
    ended.catch(() => undefined);
    signal?.addEventListener('abort', end, { once: true });
    try {
      if (signal?.aborted === true) {
        throw cancelledError();
      }
      // In a promise of its own: a plugin may throw before it returns one.
      const asked = new Promise((resolve) => resolve(ask(own.signal)));
      const settle = (): void => void (isSettled = true);
      settled = asked.then(settle, settle);
      const answer = await Promise.race([asked, ended]);
      return { answer: check(answer) };
    } catch (error) {
      if (settled !== null && !isSettled) {
        onLate?.(settled);
      }
      own.abort();
      if (signal?.aborted === true) {
        throw cancelledError();
      }
      this.note(plugin, what, error);
      return null;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', end);
    }
  }

  /** For the user alone. */
  note(plugin: string, what: string, why: unknown): void {
    this.log(`plugin "${plugin}", its documents that take comments, ${what}: ${messageOf(why).slice(0, 500)}`);
  }
}

/** A plugin can throw anything, also something that cannot be written out. */
function messageOf(why: unknown): string {
  try {
    return why instanceof Error ? why.message : String(why);
  } catch {
    return 'an error without words';
  }
}
