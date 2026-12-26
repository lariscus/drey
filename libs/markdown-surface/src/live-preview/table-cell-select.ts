import type { EditorView } from '@codemirror/view';
import { widgetLinkHref } from '../link-open';
import { rectMarkdown, rectTsv, renderedToSourceRow, type CellRect } from '../table-cells';
import { tableAt } from '../table-edit';
import { cellAt, cellContent, cellOf, editable, renderedSize, tableFromOf, widgetAt, type RenderedCell } from './table-cell-dom';
import { openCellEditor } from './table-cell-editor';

/** A press that moved further than this many pixels is no click. */
const CLICK_SLOP = 4;

/**
 * Mouse handling on a rendered table (req-596). A click without a drag
 * opens the cell editor; a drag inside one cell is the browser's own text
 * selection; a drag from one cell into another selects whole cells as a
 * rectangle. While a rectangle is up, every copy (Ctrl+C, the menu's Copy)
 * writes it as a Markdown table (`text/plain`) and an HTML table
 * (`text/html`).
 */

interface Rect {
  readonly view: EditorView;
  readonly widget: HTMLElement;
  readonly tableFrom: number;
  readonly from: RenderedCell;
  readonly to: RenderedCell;
}

const rects = new WeakMap<EditorView, Rect>();
let active: Rect | null = null;
let listening = false;

/** Wires the click, drag and copy handling into a freshly drawn table widget. */
export function attachTableCells(widget: HTMLElement, view: EditorView): void {
  widget.addEventListener('mousedown', (event) => onMouseDown(view, widget, event));
  widget.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && rects.get(view)?.widget === widget) {
      clearRect(view);
    }
  });
}

function onMouseDown(view: EditorView, widget: HTMLElement, event: MouseEvent): void {
  const target = event.target as Element | null;
  if (event.button !== 0 || target?.closest('.lp-tools, .lp-cell-input') != null) {
    return;
  }
  const start = cellOf(widget, target);
  if (start === null) {
    return;
  }
  clearRect(view);
  const pressed = { doc: view.state.doc, tableFrom: tableFromOf(view, widget) };
  let moved = false;
  const move = (ev: MouseEvent): void => {
    const over = cellOf(widget, ev.target);
    if (over === null || (!moved && over.at.row === start.at.row && over.at.col === start.at.col)) {
      return;
    }
    moved = true;
    ev.preventDefault();
    // From here on the browser must not extend its own text selection across the cells.
    widget.classList.add('lp-cell-dragging');
    window.getSelection()?.removeAllRanges();
    const tableFrom = tableFromOf(view, widget);
    if (tableFrom !== null) {
      setRect({ view, widget, tableFrom, from: start.at, to: over.at });
    }
  };
  const up = (ev: MouseEvent): void => {
    window.removeEventListener('mousemove', move, true);
    window.removeEventListener('mouseup', up, true);
    widget.classList.remove('lp-cell-dragging');
    if (moved) {
      window.getSelection()?.removeAllRanges();
      widget.tabIndex = -1;
      widget.focus({ preventScroll: true });
      return;
    }
    const selected = window.getSelection();
    const textSelected = selected !== null && !selected.isCollapsed && widget.contains(selected.anchorNode);
    const modifier = ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey;
    // A link in a cell keeps opening with a plain click (`linkActivation`); the editor opens elsewhere in the cell.
    if (textSelected || modifier || !editable(view) || widgetLinkHref(target) !== null) {
      return;
    }
    if (widget.isConnected) {
      const tableFrom = tableFromOf(view, widget);
      if (tableFrom !== null) {
        openCellEditor(view, widget, tableFrom, start.at);
      }
    } else if (pressed.tableFrom !== null && view.state.doc === pressed.doc && Math.hypot(ev.clientX - event.clientX, ev.clientY - event.clientY) <= CLICK_SLOP) {
      openAfterReveal(view, pressed.tableFrom, start.at);
    }
  };
  window.addEventListener('mousemove', move, true);
  window.addEventListener('mouseup', up, true);
}

/**
 * The press itself can put the caret into the table: in a note that is just opening, the editor takes the focus while
 * the button is down, and the source replaces the widget before the click is complete. The caret goes beside the
 * table, which draws it again, and the cell opens as in any other click.
 */
function openAfterReveal(view: EditorView, tableFrom: number, at: RenderedCell): void {
  const table = tableAt(view.state.doc.toString(), tableFrom);
  if (table === null) {
    return;
  }
  const beside = table.to < view.state.doc.length ? table.to + 1 : table.from - 1;
  if (beside < 0) {
    return;
  }
  view.dispatch({ selection: { anchor: beside } });
  const widget = widgetAt(view, tableFrom);
  if (widget !== null) {
    openCellEditor(view, widget, tableFrom, at);
  }
}

function bounds(rect: Rect): { rows: [number, number]; cols: [number, number] } {
  return {
    rows: [Math.min(rect.from.row, rect.to.row), Math.max(rect.from.row, rect.to.row)],
    cols: [Math.min(rect.from.col, rect.to.col), Math.max(rect.from.col, rect.to.col)],
  };
}

function paint(rect: Rect, on: boolean): void {
  const { rows, cols } = bounds(rect);
  for (let r = rows[0]; r <= rows[1]; r++) {
    for (let c = cols[0]; c <= cols[1]; c++) {
      cellAt(rect.widget, { row: r, col: c })?.classList.toggle('lp-cell-sel', on);
    }
  }
}

function setRect(rect: Rect): void {
  const old = rects.get(rect.view);
  if (old !== undefined) {
    paint(old, false);
  }
  rects.set(rect.view, rect);
  active = rect;
  paint(rect, true);
  listen(true);
}

/** Drops the cell rectangle of `view`, if any. */
export function clearRect(view: EditorView): void {
  const rect = rects.get(view);
  if (rect === undefined) {
    return;
  }
  paint(rect, false);
  rects.delete(view);
  if (active === rect) {
    active = null;
    listen(false);
  }
}

/** The rectangle of `view` while its widget is still on screen. */
function liveRect(view: EditorView): Rect | null {
  const rect = rects.get(view);
  if (rect !== undefined && !rect.widget.isConnected) {
    clearRect(view);
    return null;
  }
  return rect ?? null;
}

/** Whether `view` has a cell rectangle up (the context menu enables Copy for it). */
export function hasCellRect(view: EditorView): boolean {
  return liveRect(view) !== null;
}

/** What a copy of the clicked table writes: the rectangle if one is up in it, else the whole table. */
export interface TableClip {
  readonly markdown: string;
  readonly html: string;
  readonly tsv: string;
}

function clipOf(view: EditorView, widget: HTMLElement, tableFrom: number, area: { rows: [number, number]; cols: [number, number] }): TableClip | null {
  const sourceRows: number[] = [];
  const texts: string[][] = [];
  let html = '<table>';
  for (let r = area.rows[0]; r <= area.rows[1]; r++) {
    sourceRows.push(renderedToSourceRow(r));
    const row: string[] = [];
    html += '<tr>';
    for (let c = area.cols[0]; c <= area.cols[1]; c++) {
      const drawn = cellAt(widget, { row: r, col: c });
      const cell = drawn === null ? null : cellContent(drawn);
      const tag = r === 0 ? 'th' : 'td';
      row.push(cell?.textContent ?? '');
      html += `<${tag}>${cell?.innerHTML ?? ''}</${tag}>`;
    }
    html += '</tr>';
    texts.push(row);
  }
  html += '</table>';
  const rect: CellRect = { rows: sourceRows, fromCol: area.cols[0], toCol: area.cols[1] };
  const markdown = rectMarkdown(view.state.doc.toString(), tableFrom, rect);
  return markdown === null ? null : { markdown, html, tsv: rectTsv(texts) };
}

/** The clip for a copy in the table starting at `tableFrom` (the context menu's table rows). */
export function tableClip(view: EditorView, tableFrom: number): TableClip | null {
  const rect = liveRect(view);
  if (rect !== null && rect.tableFrom === tableFrom) {
    return clipOf(view, rect.widget, tableFrom, bounds(rect));
  }
  const widget = widgetAt(view, tableFrom);
  if (widget === null) {
    return null;
  }
  const size = renderedSize(widget);
  return clipOf(view, widget, tableFrom, { rows: [0, size.rows - 1], cols: [0, size.cols - 1] });
}

/** Writes `plain` (and `html`) to the clipboard through one copy command, synchronously. */
export function writeClip(plain: string, html: string | null): void {
  const onCopy = (event: ClipboardEvent): void => {
    event.clipboardData?.setData('text/plain', plain);
    if (html !== null) {
      event.clipboardData?.setData('text/html', html);
    }
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const onBefore = (event: Event): void => event.preventDefault();
  listening = false;
  document.addEventListener('beforecopy', onBefore, true);
  document.addEventListener('copy', onCopy, true);
  try {
    document.execCommand('copy');
  } finally {
    document.removeEventListener('copy', onCopy, true);
    document.removeEventListener('beforecopy', onBefore, true);
    listening = active !== null;
  }
}

// While a rectangle is up: copy writes it, `beforecopy` enables the copy
// command without a text selection, and a click elsewhere in its editor drops it.
function onDocCopy(event: ClipboardEvent): void {
  const rect = active === null ? null : liveRect(active.view);
  if (!listening || rect === null) {
    return;
  }
  const clip = clipOf(rect.view, rect.widget, rect.tableFrom, bounds(rect));
  if (clip === null) {
    return;
  }
  event.clipboardData?.setData('text/plain', clip.markdown);
  event.clipboardData?.setData('text/html', clip.html);
  event.preventDefault();
  event.stopImmediatePropagation();
}

function onDocBeforeCopy(event: Event): void {
  if (listening && active !== null && liveRect(active.view) !== null) {
    event.preventDefault();
  }
}

function onDocMouseDown(event: MouseEvent): void {
  const rect = active;
  if (rect === null || event.button !== 0) {
    return;
  }
  const target = event.target as Node | null;
  if (target !== null && rect.view.dom.contains(target) && !rect.widget.contains(target)) {
    clearRect(rect.view);
  }
}

function listen(on: boolean): void {
  listening = on;
  const method = on ? 'addEventListener' : 'removeEventListener';
  document[method]('copy', onDocCopy as EventListener, true);
  document[method]('beforecopy', onDocBeforeCopy, true);
  document[method]('mousedown', onDocMouseDown as EventListener, true);
}
