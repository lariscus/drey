import { computed, signal } from '@angular/core';
import type { ChangeStepsAt } from '../../../shared/ipc/change-steps';
import { changeOf, openRange, shownChange, undoPlace, type ChangeStep, type ShownChange, type StepRange } from '../../../shared/change-steps';

/** What the note shows: the finished text, or old and new in place. */
export type ChangeView = 'result' | 'changes';

/** A text the note can be compared with besides its steps: the version of a skill that is in use. */
export interface OtherText {
  readonly text: string;
  readonly pressedAt: number;
}

/** What the comparison starts from: the last request, the first that is still open, or the version in use. */
export type ChangeBase = 'last' | 'all' | 'version';

/** The steps of one open note and what the bar, the margin and the comparison show of them, all from the texts. */
export class NoteChange {
  constructor(readonly at: ChangeStepsAt) {}

  private readonly held = signal<readonly ChangeStep[]>([]);
  private readonly text = signal<string | null>(null);
  readonly view = signal<ChangeView>('result');
  /** Every open step together, not the last request alone. */
  readonly all = signal(false);
  private readonly other = signal<OtherText | null>(null);
  /** He chose a request of the menu, or said Done: the version in use is not compared until something new comes. */
  private readonly aside = signal<'no' | 'request' | 'done'>('no');

  readonly steps = this.held.asReadonly();
  /** The note's text the places belong to; it follows the typing after a moment. */
  readonly now = this.text.asReadonly();

  /** The first and the last step that still show something; null: no bar. */
  readonly open = computed(() => {
    const now = this.text();
    return now === null ? null : openRange(this.held(), now);
  });
  /** The version in use when the text differs from it in something a reader sees. */
  private readonly sinceVersion = computed<ShownChange | null>(() => {
    const [other, now] = [this.other(), this.text()];
    const change = other === null || now === null || other.text === now ? null : shownChange({ before: other.text, after: now }, now);
    return change === null || change.places.length === 0 ? null : change;
  });
  /** Whether the menu offers the version in use. */
  readonly offersVersion = computed(() => this.sinceVersion() !== null);
  readonly base = computed<ChangeBase>(() => (this.sinceVersion() !== null && this.aside() === 'no' ? 'version' : this.all() ? 'all' : 'last'));
  /** The steps the bar is about, which Undo and Done act on. */
  readonly range = computed<StepRange | null>(() => {
    const open = this.open();
    return open === null ? null : { first: this.all() ? open.first.id : open.last.id, last: open.last.id };
  });
  /** The text before with his own typing in it, and the places; null: nothing to show. */
  readonly shown = computed<ShownChange | null>(() => {
    if (this.base() === 'version') {
      return this.sinceVersion();
    }
    const [range, now] = [this.range(), this.text()];
    const change = range === null ? null : changeOf(this.held(), range);
    return change === null || now === null ? null : shownChange(change, now);
  });

  /** The steps as main has them, and the text at that moment; a new request begins with its result. */
  take(steps: readonly ChangeStep[], now: string): void {
    const known = this.held().at(-1)?.id;
    this.held.set(steps);
    this.text.set(now);
    if (known !== steps.at(-1)?.id) {
      this.view.set('result');
      this.all.set(false);
      this.aside.set('no');
    }
  }

  choose(base: ChangeBase): void {
    this.all.set(base === 'all');
    this.aside.set(base === 'version' ? 'no' : 'request');
  }

  /** The version in use, or none; another one is compared at once. */
  compareWith(other: OtherText | null): void {
    if (this.other()?.pressedAt !== other?.pressedAt || this.other()?.text !== other?.text) {
      this.other.set(other);
      this.aside.set('no');
    }
  }

  compares(): boolean {
    return this.other() !== null;
  }

  /** Done with the comparison to the version in use: it comes back with the next request or the next press. */
  putVersionAside(): void {
    this.aside.set('done');
  }

  /** The text with one place, or everything, as the version in use has it; null: nothing to take back. */
  backToVersion(place?: string): string | null {
    const [other, now] = [this.other(), this.text()];
    if (other === null || now === null) {
      return null;
    }
    const plan = place === undefined ? { kind: 'write' as const, text: other.text } : undoPlace(now, { before: other.text, after: now }, place);
    return plan.kind === 'write' ? plan.text : null;
  }

  typed(now: string): void {
    this.text.set(now);
  }

  /** Steps he took back in the tab, not saved yet: main keeps them until {@link saved} says which way it went. */
  private undone: readonly StepRange[] = [];

  takenBack(range: StepRange): void {
    this.undone = [...this.undone, range];
  }

  /** The tab and the file are one again: the steps whose Undo is in the file now; none when the tab was discarded. */
  saved(now: string): readonly StepRange[] {
    const undone = this.undone;
    this.undone = [];
    return undone.filter((range) => {
      const change = changeOf(this.held(), range);
      return change !== null && shownChange(change, now).places.length === 0;
    });
  }
}
