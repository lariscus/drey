/**
 * What a press on an errand does (ADR-0176): the line he saw is looked up once more, a note from others is asked for with
 * the whole line, and then the errands go out one after the other. His press is the yes, so nothing else calls this.
 */
import { equalTo, type ErrandPlace } from '../../../../shared/errands/place';
import type { ErrandStarted } from '../../shared/ask.js';
import type { OpenErrands } from './open-errands.js';

export interface ErrandRunnerPorts {
  /** Whether the note lies in a folder with text from others, as main judges it. */
  foreign(note: { readonly vaultId: string; readonly path: string }): Promise<boolean>;
  /** The dialog with the whole line. */
  confirm(place: ErrandPlace): Promise<boolean>;
  /** The line is another one now: says so and shows the place. */
  changed(place: ErrandPlace): void;
  /** Sends one errand; `into` is the chat of the one before it. The chat its answer stands in, or null: it was stopped, or never went out. */
  send(errand: { readonly place: ErrandStarted; readonly words: string }, into: string | null): Promise<string | null>;
  /** The marks and the menu are drawn anew. */
  redraw(): void;
}

interface Job {
  place: ErrandPlace;
  /** What he started together goes into one chat. */
  readonly together: { chat: string | null };
}

/** `passed`: this one does not start, and the next one may. `ended`: he stopped it, or nothing goes out. */
type Outcome = 'answered' | 'passed' | 'ended';

export class ErrandRunner {
  private queue: Job[] = [];
  private work: Promise<void> | null = null;

  constructor(
    private readonly errands: OpenErrands,
    private readonly ports: ErrandRunnerPorts,
  ) {}

  /** The errands he started, in this order, after those that still run. Resolves when none waits any more. */
  start(places: readonly ErrandPlace[]): Promise<void> {
    const together = { chat: null };
    for (const place of places.filter((one) => !this.errands.isRunning(one))) {
      this.errands.setRunning(place, true);
      this.queue.push({ place, together });
    }
    this.ports.redraw();
    if (this.work === null && this.queue.length > 0) {
      this.work = this.all();
    }
    return this.work ?? Promise.resolve();
  }

  private async all(): Promise<void> {
    try {
      for (let job = this.queue[0]; job !== undefined; job = this.queue[0]) {
        await this.next(job);
      }
    } finally {
      this.work = null;
    }
  }

  private async next(job: Job): Promise<void> {
    let outcome: Outcome = 'ended';
    try {
      outcome = await this.one(job);
    } finally {
      // His Stop, or a connection that is gone, is meant for all that wait.
      const over = this.queue.splice(0, outcome === 'ended' ? this.queue.length : 1);
      over.forEach(({ place }) => this.errands.setRunning(place, false));
      if (outcome === 'answered') {
        this.closeUp(job.place);
      }
      this.ports.redraw();
    }
  }

  private async one({ place, together }: Job): Promise<Outcome> {
    const foreign = await this.ports.foreign(place);
    if (this.errands.now(place) === null) {
      this.ports.changed(place);
      return 'passed';
    }
    if (foreign && !(await this.ports.confirm(place))) {
      return 'passed';
    }
    const errand = this.errands.now(place);
    if (errand === null) {
      this.ports.changed(place);
      return 'passed';
    }
    const chat = await this.ports.send({ place: { ...place, ...(foreign ? { seen: true as const } : {}) }, words: errand.words }, together.chat);
    together.chat = chat;
    return chat === null ? 'ended' : 'answered';
  }

  /** The result took the place of one of several equal lines: those that wait count one line less. */
  private closeUp(done: ErrandPlace): void {
    if (done.of < 2 || equalTo(this.errands.beside(done), done) !== done.of - 1) {
      return;
    }
    const waiting = this.queue.filter(({ place }) => place.vaultId === done.vaultId && place.path === done.path && place.line === done.line && place.at === done.at);
    waiting.forEach(({ place }) => this.errands.setRunning(place, false));
    for (const job of waiting) {
      const { nth } = job.place;
      job.place = { ...job.place, nth: nth > done.nth ? nth - 1 : nth, of: done.of - 1 };
      this.errands.setRunning(job.place, true);
    }
  }
}
