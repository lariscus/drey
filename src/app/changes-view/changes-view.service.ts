import { Injectable } from '@angular/core';
import type { EditorView } from '@codemirror/view';
import type { ChangedPlace } from '../../../shared/change-blocks';
import { setChangedSpans } from './change-margin';

/** What a note shows of its changes; whoever keeps the text before compares and passes it in. */
export interface NoteChanges {
  /** The text the places were found in; a surface that holds another one shows nothing until it is told anew. */
  readonly now: string;
  readonly places: readonly ChangedPlace[];
  readonly mode: 'result' | 'changes';
  /** The button at one place was pressed. */
  undo(id: string): void;
}

/** Draws the changes of a note into every surface that shows it. */
@Injectable({ providedIn: 'root' })
export class ChangesViewService {
  private readonly shown = new Map<string, NoteChanges>();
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

  /** A surface came up. Returns its detach. */
  attach(view: EditorView, keyOf: () => string | null): () => void {
    this.views.set(view, keyOf);
    // Not inside the view's own construction: a dispatch there is refused.
    setTimeout(() => {
      const changes = this.views.has(view) ? this.shown.get(keyOf() ?? '') : undefined;
      if (changes !== undefined) {
        this.push(view, changes);
      }
    });
    return () => this.views.delete(view);
  }

  private push(view: EditorView, changes: NoteChanges | null): void {
    const same = changes !== null && view.state.doc.toString() === changes.now;
    view.dispatch({ effects: setChangedSpans.of(same ? changes.places.map((place) => place.shown) : []) });
  }
}
