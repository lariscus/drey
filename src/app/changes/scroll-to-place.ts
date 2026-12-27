import { EditorView } from '@codemirror/view';
import type { ChangedPlace } from '../../../shared/change-blocks';

/** What the drawing (`@markdown-surface/changes`) named after a place: a line, a table's row, the old text above. */
function drawnFor(view: EditorView, id: string): HTMLElement | null {
  return view.contentDOM.querySelector<HTMLElement>(`[data-change~="${CSS.escape(id)}"], [data-proposal~="${CSS.escape(id)}"]`);
}

/** Brings a place to the middle of the window, in a long table its row; one higher than the window starts at its top. */
export function scrollToPlace(view: EditorView, place: Pick<ChangedPlace, 'id' | 'shown'>): void {
  view.dispatch({ effects: EditorView.scrollIntoView(place.shown.from, { y: 'center' }) });
  view.requestMeasure({
    key: scrollToPlace,
    read: () => {
      const element = drawnFor(view, place.id);
      return element === null ? null : { element, high: element.getBoundingClientRect().height > view.scrollDOM.clientHeight };
    },
    write: (drawn) => drawn?.element.scrollIntoView({ block: drawn.high ? 'start' : 'center' }),
  });
}
