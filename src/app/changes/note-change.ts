import { computed, signal } from '@angular/core';
import type { ChangeStepsAt } from '../../../shared/ipc/change-steps';
import { changeOf, openRange, shownChange, type ChangeStep, type ShownChange, type StepRange } from '../../../shared/change-steps';

/** What the note shows: the finished text, or old and new in place. */
export type ChangeView = 'result' | 'changes';

/** The steps of one open note and what the bar, the margin and the comparison show of them, all from the texts. */
export class NoteChange {
  constructor(readonly at: ChangeStepsAt) {}

  private readonly held = signal<readonly ChangeStep[]>([]);
  private readonly text = signal<string | null>(null);
  readonly view = signal<ChangeView>('result');
  /** Every open step together, not the last request alone. */
  readonly all = signal(false);

  readonly steps = this.held.asReadonly();
  /** The note's text the places belong to; it follows the typing after a moment. */
  readonly now = this.text.asReadonly();

  /** The first and the last step that still show something; null: no bar. */
  readonly open = computed(() => {
    const now = this.text();
    return now === null ? null : openRange(this.held(), now);
  });
  /** The steps the bar is about, which Undo and Done act on. */
  readonly range = computed<StepRange | null>(() => {
    const open = this.open();
    return open === null ? null : { first: this.all() ? open.first.id : open.last.id, last: open.last.id };
  });
  /** The text before with his own typing in it, and the places; null: nothing to show. */
  readonly shown = computed<ShownChange | null>(() => {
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
    }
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
