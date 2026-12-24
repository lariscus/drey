import type { TypeFailure } from '../shared/typed-command';

/** After this the owner is told that the shell never said it is ready; the command is not typed later behind his back. */
export const GIVE_UP_MS = 30_000;

interface Waiting {
  readonly command: string;
  readonly signal: string;
  readonly giveUp: ReturnType<typeof setTimeout>;
  readonly settle: (failure: TypeFailure | null) => void;
  /** The end of the output so far: a signal can come in two pieces. */
  tail: string;
}

/** Types each prepared command once, when its new shell says it waits at the prompt. It never sends an Enter. */
export class TypedCommands {
  private readonly waiting = new Map<string, Waiting>();
  private readonly outcomes = new Map<string, Promise<TypeFailure | null>>();

  constructor(private readonly write: (sessionId: string, command: string) => void) {}

  /** Before the shell starts: its first output may come before the answer that it runs. */
  expect(sessionId: string, command: string, signal: string): void {
    this.outcomes.set(
      sessionId,
      new Promise((settle) => {
        const giveUp = setTimeout(() => this.finish(sessionId, 'not_ready'), GIVE_UP_MS);
        this.waiting.set(sessionId, { command, signal, giveUp, settle, tail: '' });
      }),
    );
  }

  output(sessionId: string, chunk: string): void {
    const entry = this.waiting.get(sessionId);
    if (entry === undefined) {
      return;
    }
    const seen = entry.tail + chunk;
    if (seen.includes(entry.signal)) {
      this.finish(sessionId, null);
      this.write(sessionId, entry.command);
    } else {
      entry.tail = seen.slice(-entry.signal.length);
    }
  }

  /** The owner typed before the command stood there: his keys may have started a program, so it stays out. */
  input(sessionId: string, data: string): void {
    // What begins with Escape is the terminal's own answer to the shell (its position, the focus).
    if (data !== '' && !data.startsWith('\x1b')) {
      this.finish(sessionId, 'typed_first');
    }
  }

  ended(sessionId: string): void {
    this.finish(sessionId, 'ended');
  }

  /** Null once the command stands at the prompt, else why it does not. Asked once. */
  async outcome(sessionId: string): Promise<TypeFailure | null> {
    const outcome = this.outcomes.get(sessionId);
    this.outcomes.delete(sessionId);
    return outcome === undefined ? 'ended' : outcome;
  }

  private finish(sessionId: string, failure: TypeFailure | null): void {
    const entry = this.waiting.get(sessionId);
    if (entry !== undefined) {
      this.waiting.delete(sessionId);
      clearTimeout(entry.giveUp);
      entry.settle(failure);
    }
  }
}
