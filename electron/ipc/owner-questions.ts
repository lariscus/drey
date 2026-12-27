/**
 * The questions of the main process that wait for the owner in the window. A question waits until he answers. It ends
 * without an answer when the turn stops, when the window goes or loads anew, and for a program connected over MCP
 * {@link PROGRAM_WAIT_MS} after it came onto the screen ({@link OwnerQuestions.shown}; before that another question stands
 * in front of it): such a program stops waiting by itself, and a later yes would act behind its back.
 * Without an answer the wait rejects: a model must never read that the owner declined what he never answered.
 */
import type { WebContents } from 'electron';
import { cancelledError } from '../../shared/abort';

/** One question that waits. */
interface Waiting {
  answer(approved: boolean): void;
  shown(): void;
}

const PROGRAM_WAIT_MS = 120_000;

/** The owner said neither yes nor no. The message is what the model reads. */
export class NotAnsweredError extends Error {
  override readonly name = 'NotAnsweredError';
}

const NO_WINDOW = 'Drey has no window open, so the user could not be asked and nothing was done';
const WINDOW_GONE = 'the window with the question was closed or loaded anew before the user answered, so nothing was done';
const TOO_LATE = 'the user has not answered within two minutes, so nothing was done. That is not a no: ask the user before you try again';

export interface OwnerQuestion {
  /** The channel that puts it into the window, and the one that takes it back. */
  readonly channels: { readonly ask: string; readonly withdraw: string };
  readonly payload: object;
  /** A program connected over MCP asks. */
  readonly ofProgram: boolean;
  readonly signal?: AbortSignal;
}

/** What ends the wait for one answer from outside. */
const GONE = ['destroyed', 'render-process-gone', 'did-navigate'] as const;

export class OwnerQuestions {
  private readonly pending = new Map<number, Waiting>();
  private seq = 0;

  constructor(private readonly window: () => WebContents | null) {}

  ask({ channels, payload, ofProgram, signal }: OwnerQuestion): Promise<boolean> {
    if (signal?.aborted === true) {
      return Promise.reject(cancelledError());
    }
    const contents = this.window();
    if (contents === null) {
      return Promise.reject(new NotAnsweredError(NO_WINDOW));
    }
    const id = ++this.seq;
    return new Promise<boolean>((resolve, reject) => {
      let timer: NodeJS.Timeout | undefined;
      const end = (): void => {
        this.pending.delete(id);
        clearTimeout(timer);
        signal?.removeEventListener('abort', stopped);
        GONE.forEach((event) => contents.removeListener(event as 'destroyed', gone));
      };
      const withdraw = (why: Error): void => {
        end();
        if (!contents.isDestroyed()) {
          contents.send(channels.withdraw, id);
        }
        reject(why);
      };
      const stopped = (): void => withdraw(cancelledError());
      const gone = (): void => withdraw(new NotAnsweredError(WINDOW_GONE));
      signal?.addEventListener('abort', stopped, { once: true });
      GONE.forEach((event) => contents.on(event as 'destroyed', gone));
      this.pending.set(id, {
        answer: (approved) => {
          end();
          resolve(approved);
        },
        shown: () => {
          timer ??= ofProgram ? setTimeout(() => withdraw(new NotAnsweredError(TOO_LATE)), PROGRAM_WAIT_MS) : undefined;
        },
      });
      contents.send(channels.ask, { id, ...payload });
    });
  }

  answer(id: number, approved: boolean): void {
    this.pending.get(id)?.answer(approved);
  }

  /** The question stands on the screen now, no longer behind another. */
  shown(id: number): void {
    this.pending.get(id)?.shown();
  }
}
