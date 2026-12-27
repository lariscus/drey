import type { EditorView } from '@codemirror/view';
import type { ChangedPlace } from '../../../../shared/change-blocks';
import { tableFromOf } from '../live-preview/table-cell-dom';
import { reachOf } from '../live-preview/table-width-view';

/** Where the drawn places stand, for the marks beside the text and for holding the reading position. */

/** What CodeMirror pads a line with at the right. */
export const LINE_END_PX = 2;
/** What a box leaves free under itself (`theme.ts`). */
const BOX_GAP_PX = 4;
/** The bar at a place whose text is gone. */
const GONE_PX = 14;

export interface Extent {
  readonly top: number;
  readonly bottom: number;
  /** The middle of the place's first line, for the sign. */
  readonly line: number;
}

const px = (value: string): number => Number.parseFloat(value) || 0;

/** Where an element's own text stands: without a heading's room above it. */
export function extentOf(element: HTMLElement): Extent {
  const rect = element.getBoundingClientRect();
  const first = element.matches('tr') ? (element.querySelector<HTMLElement>('td, th') ?? element) : element;
  const style = getComputedStyle(first);
  const padded = !element.matches('tr');
  const text = rect.top + px(style.paddingTop);
  // The last line under an old text closes the box: its padding is inside, but for the gap below.
  const under = element.matches('.cm-change-now-last') ? BOX_GAP_PX : px(style.paddingBottom);
  return {
    top: padded ? text : rect.top,
    bottom: rect.bottom - (padded ? under : 0),
    line: text + (px(style.lineHeight) || rect.height) / 2,
  };
}

/** The extent of every place that is drawn, in the window's coordinates. */
export function placeExtents(view: EditorView): Map<string, Extent> {
  const found = new Map<string, Extent>();
  for (const element of view.contentDOM.querySelectorAll<HTMLElement>('[data-change]')) {
    const at = extentOf(element);
    for (const id of element.dataset['change']!.split(' ')) {
      const before = found.get(id);
      found.set(id, before === undefined ? at : { top: Math.min(before.top, at.top), bottom: Math.max(before.bottom, at.bottom), line: before.top <= at.top ? before.line : at.line });
    }
  }
  return found;
}

/** A place nothing in the text is drawn for: a diagram or a folded frontmatter, or the spot where a block stood. */
export function extentAt(view: EditorView, place: Pick<ChangedPlace, 'shown' | 'change'>): Extent | null {
  const { from, to } = place.shown;
  if (from < view.viewport.from || from > view.viewport.to) {
    return null;
  }
  const block = view.lineBlockAt(from);
  const line = view.defaultLineHeight / 2;
  if (place.change !== 'removed') {
    const top = view.documentTop + block.top;
    return { top, bottom: view.documentTop + view.lineBlockAt(to).bottom, line: top + line };
  }
  const at = view.documentTop + (from === block.from ? block.top : block.bottom);
  return { top: at - GONE_PX / 2, bottom: at + GONE_PX / 2, line: at };
}

/** How far the table a place stands in reaches beyond the text. */
export function reachAt(view: EditorView, { shown }: Pick<ChangedPlace, 'shown'>, tables: ReadonlyMap<number, HTMLElement>): { readonly left: number; readonly right: number } {
  const table = tables.size === 0 ? undefined : tables.get(view.lineBlockAt(shown.from).from);
  return table === undefined ? { left: 0, right: 0 } : reachOf(table);
}

export function drawnTables(view: EditorView): Map<number, HTMLElement> {
  const tables = new Map<number, HTMLElement>();
  for (const widget of view.contentDOM.querySelectorAll<HTMLElement>('.lp-table')) {
    const from = tableFromOf(view, widget);
    if (from !== null) {
      tables.set(from, widget);
    }
  }
  return tables;
}

/** Where the text's column stands in the scroller, whose own coordinates the marks beside it have; `y`: what a window's top becomes there. */
export function textEdges(view: EditorView): { readonly y: number; readonly textLeft: number; readonly textRight: number } {
  const scroller = view.scrollDOM.getBoundingClientRect();
  const content = view.contentDOM.getBoundingClientRect();
  const style = getComputedStyle(view.contentDOM);
  const x = view.scrollDOM.scrollLeft - scroller.left - view.scrollDOM.clientLeft;
  const y = view.scrollDOM.scrollTop - scroller.top - view.scrollDOM.clientTop;
  const textLeft = Math.round(content.left + x + px(style.paddingLeft) + (px(style.getPropertyValue('--lp-edge')) || 6));
  const textRight = content.right + x - px(style.paddingRight) - LINE_END_PX;
  return { y, textLeft, textRight };
}
