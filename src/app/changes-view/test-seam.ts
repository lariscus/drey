import { inject } from '@angular/core';
import { EditorView } from '@codemirror/view';
import { placesBetween, withoutPlace } from '../../../shared/change-blocks';
import { EditorService } from '../services/editor.service';
import { ChangesViewService, type NoteChanges } from './changes-view.service';

/**
 * Drives the drawing in an e2e spec while nothing in the app does yet: `drey-test:changes` on the document shows the
 * active note against the text before that it carries. Deaf unless the spec set the storage key before the app started.
 */
const STORAGE_KEY = 'drey.test.changes';

interface Asked {
  readonly before: string;
  readonly mode: NoteChanges['mode'] | null;
}

export function listenForTestChanges(): void {
  const changes = inject(ChangesViewService);
  const editor = inject(EditorService);
  if (localStorage.getItem(STORAGE_KEY) === null) {
    return;
  }
  const show = ({ before, mode }: Asked): void => {
    const key = editor.activePath();
    const dom = document.querySelector<HTMLElement>('app-editor .cm-editor');
    const view = dom === null ? null : EditorView.findFromDOM(dom);
    if (key === null || view === null) {
      return;
    }
    if (mode === null) {
      changes.show(key, null);
      return;
    }
    const now = view.state.doc.toString();
    const undo = (id: string): void => {
      const insert = withoutPlace(before, view.state.doc.toString(), id);
      if (insert !== null) {
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert } });
        show({ before, mode });
      }
    };
    changes.show(key, { now, places: placesBetween(before, now), mode, undo });
  };
  document.addEventListener('drey-test:changes', (event) => show((event as CustomEvent<Asked>).detail));
}
