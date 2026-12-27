import type { EditorView } from '@codemirror/view';
import { renderedRows, tableFromOf } from '../live-preview/table-cell-dom';
import { placeExtents } from './extents';

/**
 * Old text comes in and goes away above and in what he reads. The block at the top of the window stays where it is:
 * its top is measured before and after, and the scroll position takes up the difference.
 */

/** A line of a drawn block is at least this high: so much of the block at the top stays in the window. */
const ROW_PX = 30;
/** Bringing the anchor back can draw other blocks above it whose height was only estimated. */
const ROUNDS = 6;

interface Anchor {
  /** The place it belongs to, whose old text is part of it. */
  readonly id: string | null;
  /** The line, or the table and its row. */
  readonly pos: number;
  readonly row: number | null;
  /** Its top below the window's. */
  readonly offset: number;
}

function extent(view: EditorView, { id, pos, row }: Pick<Anchor, 'id' | 'pos' | 'row'>): { top: number; bottom: number } | null {
  const place = id === null ? undefined : placeExtents(view).get(id);
  if (place !== undefined) {
    return place;
  }
  for (const element of units(view)) {
    if (row === null ? element.matches('.cm-line') && view.posAtDOM(element) === pos : rowOf(view, element)?.row === row && rowOf(view, element)?.pos === pos) {
      return element.getBoundingClientRect();
    }
  }
  return null;
}

function units(view: EditorView): NodeListOf<HTMLElement> {
  return view.contentDOM.querySelectorAll<HTMLElement>('.cm-line, .lp-table tr:not([data-change-old])');
}

function rowOf(view: EditorView, element: HTMLElement): { readonly pos: number; readonly row: number } | null {
  const widget = element.closest<HTMLElement>('.lp-table');
  const pos = widget === null ? null : tableFromOf(view, widget);
  return widget === null || pos === null ? null : { pos, row: renderedRows(widget).indexOf(element as HTMLTableRowElement) };
}

function anchorOf(view: EditorView): Anchor | null {
  const top = view.scrollDOM.getBoundingClientRect().top;
  if (view.scrollDOM.scrollTop <= 0) {
    return null;
  }
  // The block that is cut by the window's edge or starts first under it, its old text included.
  for (const [id, at] of placeExtents(view)) {
    if (at.top <= top && at.bottom > top + 1) {
      return { id, ...positionOf(view, top), offset: at.top - top };
    }
  }
  for (const element of units(view)) {
    const rect = element.getBoundingClientRect();
    if (rect.bottom > top + 1) {
      const row = rowOf(view, element);
      const id = element.closest<HTMLElement>('[data-change]')?.dataset['change']?.split(' ')[0] ?? null;
      const own = id === null ? undefined : placeExtents(view).get(id);
      return { id, pos: row?.pos ?? view.posAtDOM(element), row: row?.row ?? null, offset: (own ?? rect).top - top };
    }
  }
  return null;
}

/** Where to look for a place that is not drawn any more: a removed block has nothing in the result. */
function positionOf(view: EditorView, top: number): Pick<Anchor, 'pos' | 'row'> {
  return { pos: view.lineBlockAtHeight(top - view.documentTop).from, row: null };
}

/** Runs `change`, which dispatches, and puts the block at the top of the window back to where it was. */
export function keepingPlace(view: EditorView, change: () => void): void {
  const anchor = anchorOf(view);
  change();
  if (anchor === null) {
    return;
  }
  for (let round = 0; round < ROUNDS; round++) {
    // Asking for a position brings a waiting measurement forward: the DOM is the new one.
    view.coordsAtPos(Math.min(anchor.pos, view.state.doc.length));
    const top = view.scrollDOM.getBoundingClientRect().top;
    const at = extent(view, anchor);
    const now = at?.top ?? view.documentTop + view.lineBlockAt(Math.min(anchor.pos, view.state.doc.length)).top;
    const height = at === null ? ROW_PX : at.bottom - at.top;
    const by = now - top - Math.max(anchor.offset, Math.min(0, ROW_PX - height));
    if (Math.abs(by) < 1) {
      return;
    }
    const before = view.scrollDOM.scrollTop;
    view.scrollDOM.scrollTop = before + by;
    if (view.scrollDOM.scrollTop === before) {
      return;
    }
    view.requestMeasure();
  }
}
