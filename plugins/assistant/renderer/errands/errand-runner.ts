/**
 * What a press on an errand does (ADR-0176): the line he saw is looked up once more, a note from others is asked for with
 * the whole line, and then the errands go out one after the other. His press is the yes, so nothing else calls this.
 */
import type { ErrandPlace } from '../../../../shared/errands/place';
import type { ErrandStarted } from '../../shared/ask.js';
import type { OpenErrands } from './open-errands.js';

export interface ErrandRunnerPorts {
  /** Whether the note lies in a folder with text from others, as main judges it. */
  foreign(note: { readonly vaultId: string; readonly path: string }): Promise<boolean>;
  /** The dialog with the whole line. */
  confirm(place: ErrandPlace): Promise<boolean>;
  /** The line is another one now: says so and shows the place. */
  changed(place: ErrandPlace): void;
  /** Sends one errand; `into` is the chat of the one before it. The chat it stands in, or null when it did not go out. */
  send(errand: { readonly place: ErrandStarted; readonly words: string }, into: string | null): Promise<string | null>;
  /** The marks and the menu are drawn anew. */
  redraw(): void;
}

export class ErrandRunner {
  private last: Promise<void> = Promise.resolve();

  constructor(
    private readonly errands: OpenErrands,
    private readonly ports: ErrandRunnerPorts,
  ) {}

  /** The errands he started, in this order; several go into one chat. Resolves when all have ended. */
  start(places: readonly ErrandPlace[]): Promise<void> {
    const fresh = places.filter((place) => !this.errands.isRunning(place));
    fresh.forEach((place) => this.errands.setRunning(place, true));
    this.ports.redraw();
    const run = this.last.then(() => this.all(fresh));
    this.last = run.catch(() => undefined);
    return run;
  }

  private async all(places: readonly ErrandPlace[]): Promise<void> {
    let chat: string | null = null;
    for (const place of places) {
      try {
        chat = (await this.one(place, chat)) ?? chat;
      } finally {
        this.errands.setRunning(place, false);
        this.ports.redraw();
      }
    }
  }

  private async one(place: ErrandPlace, into: string | null): Promise<string | null> {
    const foreign = await this.ports.foreign(place);
    if (this.errands.now(place) === null) {
      this.ports.changed(place);
      return null;
    }
    if (foreign && !(await this.ports.confirm(place))) {
      return null;
    }
    const errand = this.errands.now(place);
    if (errand === null) {
      this.ports.changed(place);
      return null;
    }
    return this.ports.send({ place: { ...place, ...(foreign ? { seen: true as const } : {}) }, words: errand.words }, into);
  }
}
