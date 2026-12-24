import { EditorView } from '@codemirror/view';

/** A character of an editor and the height it stood at on the screen. */
interface HeldPlace {
  readonly view: EditorView;
  readonly pos: number;
  /** At a wrap a character has two places; the caret says which one is its own. */
  readonly side: -1 | 1;
  readonly top: number;
}

/**
 * Remembers where the text of every editor under `area` stands, before its column gets another width: the line with
 * the caret while that is in view, else the first line shown. The function handed back puts the texts there again, as
 * far as they can scroll. Call it once the new width is laid out and before it is painted, and nothing jumps.
 */
export function holdText(area: HTMLElement): () => void {
  const held = [...area.querySelectorAll<HTMLElement>('.cm-editor')]
    .map((dom) => EditorView.findFromDOM(dom))
    .filter((view) => view !== null)
    .map(placeOf)
    .filter((place) => place !== null);
  return () => held.forEach(putBack);
}

function placeOf(view: EditorView): HeldPlace | null {
  const box = view.scrollDOM.getBoundingClientRect();
  const shown = (top: number | undefined): top is number => top !== undefined && top >= box.top && top < box.bottom;
  const { head, assoc } = view.state.selection.main;
  const side = assoc < 0 ? -1 : 1;
  const caretTop = view.coordsAtPos(head, side)?.top;
  if (shown(caretTop)) {
    return { view, pos: head, side, top: caretTop };
  }
  const first = view.posAtCoords({ x: view.contentDOM.getBoundingClientRect().left + 1, y: box.top + 1 }, false);
  const top = view.coordsAtPos(first)?.top;
  return top === undefined ? null : { view, pos: first, side: 1, top };
}

function putBack({ view, pos, side, top }: HeldPlace): void {
  if (!view.dom.isConnected || pos > view.state.doc.length) {
    return;
  }
  // The heights of the lines are read anew with the question for the place.
  view.requestMeasure();
  const now = view.coordsAtPos(pos, side)?.top;
  if (now !== undefined && Math.abs(now - top) >= 1) {
    view.scrollDOM.scrollTop += now - top;
  }
}
