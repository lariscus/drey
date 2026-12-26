import { Injectable, inject } from '@angular/core';
import type { EditorView } from '@codemirror/view';
import { showChanges, type ChangesConfig, type ChangesMode } from '@markdown-surface/changes';
import type { ChangedPlace } from '../../../shared/change-blocks';
import { I18nService } from '../i18n';

/** What a note shows of its changes; whoever keeps the text before compares and passes it in. */
export interface NoteChanges {
  /** The text the places were found in; a surface that holds another one shows nothing until it is told anew. */
  readonly now: string;
  readonly places: readonly ChangedPlace[];
  readonly mode: ChangesMode;
  /** The button at one place was pressed. */
  undo(id: string): void;
}

/**
 * Draws the changes of a note into every surface that shows it (approved pictures 01 and 02). It knows neither where
 * the text before comes from nor what taking a place back does.
 */
@Injectable({ providedIn: 'root' })
export class ChangesViewService {
  private readonly i18n = inject(I18nService);
  private readonly shown = new Map<string, NoteChanges>();
  /** Every surface, with how to read which note it shows: the tab can change under it. */
  private readonly views = new Map<EditorView, () => string | null>();

  /** Shows the changes of the note with this tab key, or stops (`null`). Call it again after every edit of the note. */
  show(key: string, changes: NoteChanges | null): void {
    if (changes === null) {
      this.shown.delete(key);
    } else {
      this.shown.set(key, changes);
    }
    for (const [view, keyOf] of this.views) {
      if (keyOf() === key) {
        this.push(view, changes);
      }
    }
  }

  /** A surface came up, or a document was loaded into it. Returns its detach. */
  attach(view: EditorView, keyOf: () => string | null): () => void {
    this.views.set(view, keyOf);
    // Not inside the view's own construction: a dispatch there is refused.
    setTimeout(() => {
      const key = this.views.has(view) ? keyOf() : null;
      const changes = key === null ? undefined : this.shown.get(key);
      if (changes !== undefined) {
        this.push(view, changes);
      }
    });
    return () => this.views.delete(view);
  }

  /** The drawing's words and its one action, for a surface that shows the note `keyOf` names. */
  config(keyOf: () => string | null): ChangesConfig {
    return {
      labels: {
        before: this.i18n.t('changes.before'),
        now: this.i18n.t('changes.now'),
        added: this.i18n.t('changes.added'),
        removed: this.i18n.t('changes.removed'),
        undo: (column) => (column === null ? this.i18n.t('changes.undo') : this.i18n.t('changes.undo_column', { column })),
      },
      onUndo: (id) => this.shown.get(keyOf() ?? '')?.undo(id),
    };
  }

  private push(view: EditorView, changes: NoteChanges | null): void {
    const same = changes !== null && view.state.doc.toString() === changes.now;
    showChanges(view, same ? { places: changes.places, mode: changes.mode } : null);
  }
}
