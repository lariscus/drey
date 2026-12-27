import { effect, inject, untracked } from '@angular/core';
import { ChangesViewService } from './changes-view.service';
import { ProposalsService } from '../comments';

/** Hands what waits in the open notes to the drawing in the text. Run once at the start. */
export function registerProposals(): void {
  const proposals = inject(ProposalsService);
  const view = inject(ChangesViewService);
  let drawn: ReadonlySet<string> = new Set();
  effect(() => {
    const shown = proposals.shownNotes();
    untracked(() => {
      for (const key of drawn) {
        if (!shown.has(key)) {
          view.showProposals(key, null);
        }
      }
      shown.forEach((note, key) => view.showProposals(key, note));
      drawn = new Set(shown.keys());
    });
  });
}
