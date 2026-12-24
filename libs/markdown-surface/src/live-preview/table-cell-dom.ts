import { EditorView } from '@codemirror/view';
import { tableAt } from '../table-edit';

/**
 * DOM lookups shared by the Live Preview cell editor and the cell-rectangle
 * selection (req-596): where a rendered table widget starts in the source,
 * which rendered cell an element is, and the cell at a rendered position.
 */

/** A rendered cell's position: its `<tr>` index (header 0) and column. */
export interface RenderedCell {
  readonly row: number;
  readonly col: number;
}

/**
 * The document offset of the table a rendered `.lp-table` widget stands for
 * (its header line's start), or `null`. `posAtDOM` on a block widget lands
 * on its range start or just before it, hence the probe one further.
 */
export function tableFromOf(view: EditorView, widget: HTMLElement): number | null {
  let pos: number;
  try {
    pos = view.posAtDOM(widget);
  } catch {
    return null;
  }
  const doc = view.state.doc;
  const text = doc.toString();
  for (const probe of [pos, Math.min(pos + 1, doc.length)]) {
    const lineFrom = doc.lineAt(probe).from;
    const table = tableAt(text, lineFrom);
    if (table !== null && table.from === lineFrom) {
      return lineFrom;
    }
  }
  return null;
}

/** The rendered `<tr>` rows of a widget's table. */
export function renderedRows(widget: HTMLElement): HTMLTableRowElement[] {
  const table = widget.querySelector('table');
  return table === null ? [] : [...table.querySelectorAll('tr')];
}

/** The `<td>` / `<th>` `el` sits in, inside `widget`'s table, and where it is. */
export function cellOf(widget: HTMLElement, el: EventTarget | null): { cell: HTMLTableCellElement; at: RenderedCell } | null {
  const cell = el instanceof Element ? el.closest('td, th') : null;
  if (!(cell instanceof HTMLTableCellElement) || !widget.contains(cell)) {
    return null;
  }
  const row = renderedRows(widget).indexOf(cell.parentElement as HTMLTableRowElement);
  return row < 0 ? null : { cell, at: { row, col: cell.cellIndex } };
}

/** The cell at a rendered position, or `null` outside the table. */
export function cellAt(widget: HTMLElement, at: RenderedCell): HTMLTableCellElement | null {
  const row = renderedRows(widget)[at.row];
  const cell = row?.cells[at.col];
  return cell instanceof HTMLTableCellElement ? cell : null;
}

/** The number of rendered rows and the header's column count. */
export function renderedSize(widget: HTMLElement): { rows: number; cols: number } {
  const rows = renderedRows(widget);
  return { rows: rows.length, cols: rows[0]?.cells.length ?? 0 };
}

/** The rendered widget of the table starting at `tableFrom`, after a redraw. */
export function widgetAt(view: EditorView, tableFrom: number): HTMLElement | null {
  for (const el of view.contentDOM.querySelectorAll<HTMLElement>('.lp-table')) {
    if (tableFromOf(view, el) === tableFrom) {
      return el;
    }
  }
  return null;
}

/** Whether the surface takes edits (not the read-only view mode). */
export function editable(view: EditorView): boolean {
  return !view.state.readOnly && view.state.facet(EditorView.editable);
}
