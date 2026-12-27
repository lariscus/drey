import { effect, inject, untracked } from '@angular/core';
import { ChangesViewService } from '../changes-view';
import { CardRenderersService } from '../conversation';
import { I18nService } from '../i18n';
import { DiagramChangesService } from '../comments';
import { changedNoteCard } from './changed-note-card';
import { ChangesService } from './changes.service';

/** Hands what requests changed in the open notes to the drawing in the text, and draws the line of a changed note in the chats. Run once at the start. */
export function registerChanges(): void {
  const changes = inject(ChangesService);
  const view = inject(ChangesViewService);
  inject(CardRenderersService).register('core', changedNoteCard(changes, inject(DiagramChangesService), inject(I18nService)));
  let drawn: ReadonlySet<string> = new Set();
  effect(() => {
    const shown = changes.shownNotes();
    untracked(() => {
      for (const key of drawn) {
        if (!shown.has(key)) {
          view.show(key, null);
        }
      }
      shown.forEach((note, key) => view.show(key, note));
      drawn = new Set(shown.keys());
    });
  });
}
