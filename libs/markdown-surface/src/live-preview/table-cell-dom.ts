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

/** On a row or a cell that is drawn for the text before (`changes/`): it stands in no source and counts nowhere. */
const NOT_IN_SOURCE = '[data-change-old]';

/** The rendered `<tr>` rows of a widget's table. */
export function renderedRows(widget: HTMLElement): HTMLTableRowElement[] {
  const table = widget.querySelector('table');
  return table === null ? [] : [...table.querySelectorAll('tr')].filter((row) => !row.matches(NOT_IN_SOURCE));
}

/** The cells of a rendered row, by column. */
export function renderedCells(row: HTMLTableRowElement): HTMLTableCellElement[] {
  return [...row.cells].filter((cell) => !cell.matches(NOT_IN_SOURCE));
}

/** A rendered cell as it stands in the note: without what is drawn in it for the text before. */
export function cellContent(cell: HTMLTableCellElement): HTMLElement {
  const copy = cell.cloneNode(true) as HTMLElement;
  if (cell.querySelector(`${NOT_IN_SOURCE}, .cm-change-ins, .cm-proposal-gone`) !== null) {
    copy.querySelectorAll(`${NOT_IN_SOURCE}, .cm-change-box > svg`).forEach((old) => old.remove());
    copy.querySelectorAll('.cm-change-ins, .cm-proposal-gone, .cm-change-box, .cm-change-text, .cm-change-body').forEach((wrap) => wrap.replaceWith(...wrap.childNodes));
  }
  return copy;
}

/** The `<td>` / `<th>` `el` sits in, inside `widget`'s table, and where it is. */
export function cellOf(widget: HTMLElement, el: EventTarget | null): { cell: HTMLTableCellElement; at: RenderedCell } | null {
  const cell = el instanceof Element ? el.closest('td, th') : null;
  if (!(cell instanceof HTMLTableCellElement) || !widget.contains(cell)) {
    return null;
  }
  const element = cell.parentElement as HTMLTableRowElement;
  const row = renderedRows(widget).indexOf(element);
  const col = renderedCells(element).indexOf(cell);
  return row < 0 || col < 0 ? null : { cell, at: { row, col } };
}

/** The cell at a rendered position, or `null` outside the table. */
export function cellAt(widget: HTMLElement, at: RenderedCell): HTMLTableCellElement | null {
  const row = renderedRows(widget)[at.row];
  return row === undefined ? null : (renderedCells(row)[at.col] ?? null);
}

/** The number of rendered rows and the header's column count. */
export function renderedSize(widget: HTMLElement): { rows: number; cols: number } {
  const rows = renderedRows(widget);
  return { rows: rows.length, cols: rows[0] === undefined ? 0 : renderedCells(rows[0]).length };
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
