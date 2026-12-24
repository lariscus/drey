import { Facet, Transaction, type ChangeSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { cellMove, type CellKey, type CellMove } from '../table-cell-nav';
import { appendRow, readCell, renderedToSourceRow, writeCell } from '../table-cells';
import { contentRows, tableAt } from '../table-edit';
import { newRowStartCol } from '../table-id';
import { cellAt, renderedSize, widgetAt, type RenderedCell } from './table-cell-dom';

/**
 * The Live Preview cell editor (req-596): a click on a rendered table cell
 * puts an `<input>` with the cell's raw source into it. A commit writes
 * that one cell back as ONE transaction (`writeCell`, `input.table`), the
 * widget redraws from the new source, and a move (Tab, Enter, arrows)
 * re-opens the editor in the redrawn widget's target cell.
 *
 * The widget keeps every event away from CodeMirror (`ignoreWidgetEvent`),
 * so the input's keys never reach the editor's keymap; the input's own
 * undo works while it is open, CodeMirror's undo takes back a commit.
 */

/** The input's accessible name; the host passes its catalog string. */
export const tableCellLabel = Facet.define<string, string>({
  combine: (values) => values[0] ?? 'Edit cell',
});

interface OpenCell {
  readonly view: EditorView;
  readonly tableFrom: number;
  readonly at: RenderedCell;
  readonly cell: HTMLTableCellElement;
  readonly input: HTMLInputElement;
  readonly rendered: Node[];
  done: boolean;
}

const open = new WeakMap<EditorView, OpenCell>();

/** Opens the editor on a rendered cell of the table starting at `tableFrom`. */
export function openCellEditor(view: EditorView, widget: HTMLElement, tableFrom: number, at: RenderedCell): boolean {
  open.get(view)?.input.blur();
  const cell = cellAt(widget, at);
  const raw = readCell(view.state.doc.toString(), tableFrom, renderedToSourceRow(at.row), at.col);
  if (cell === null || raw === null) {
    return false;
  }
  const width = cell.getBoundingClientRect().width;
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'lp-cell-input';
  input.value = raw;
  input.spellcheck = true;
  input.setAttribute('aria-label', view.state.facet(tableCellLabel));
  if (width > 0) {
    input.style.minWidth = `${Math.round(width)}px`;
  }
  const state: OpenCell = { view, tableFrom, at, cell, input, rendered: [...cell.childNodes], done: false };
  cell.classList.add('lp-cell-editing');
  cell.replaceChildren(input);
  open.set(view, state);
  input.addEventListener('keydown', (event) => onKey(state, event));
  input.addEventListener('blur', () => finish(state, true, null));
  input.focus();
  input.setSelectionRange(raw.length, raw.length);
  return true;
}

function keyOf(event: KeyboardEvent, input: HTMLInputElement): CellKey | 'Escape' | null {
  if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) {
    return null;
  }
  const collapsed = input.selectionStart === input.selectionEnd;
  switch (event.key) {
    case 'Tab':
      return event.shiftKey ? 'ShiftTab' : 'Tab';
    case 'Enter':
      return event.shiftKey ? null : 'Enter';
    case 'Escape':
      return 'Escape';
    case 'ArrowUp':
      return event.shiftKey ? null : 'Up';
    case 'ArrowDown':
      return event.shiftKey ? null : 'Down';
    case 'ArrowLeft':
      return !event.shiftKey && collapsed && input.selectionStart === 0 ? 'Left' : null;
    case 'ArrowRight':
      return !event.shiftKey && collapsed && input.selectionEnd === input.value.length ? 'Right' : null;
    default:
      return null;
  }
}

function onKey(state: OpenCell, event: KeyboardEvent): void {
  const key = keyOf(event, state.input);
  if (key === null) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  if (key === 'Escape') {
    finish(state, false, { kind: 'exit', dir: 'below' });
    return;
  }
  const widget = state.cell.closest<HTMLElement>('.lp-table');
  const move = widget === null ? ({ kind: 'stay' } as const) : cellMove(state.at, renderedSize(widget), key);
  if (move.kind !== 'stay') {
    finish(state, true, move);
  }
}

/**
 * Closes the editor: commits the value (unless `commit` is false) together
 * with a new row for `addRow`, then follows `move` -- re-opening in the
 * redrawn widget, or putting the caret outside the table for `exit`. A
 * blur (`move` null) only commits and leaves focus where it went.
 *
 * The new row's id numbers itself (req-597); the editor opens in the cell
 * after it.
 */
function finish(state: OpenCell, commit: boolean, move: CellMove | null): void {
  if (state.done) {
    return;
  }
  state.done = true;
  open.delete(state.view);
  const { view, tableFrom, at } = state;
  const text = view.state.doc.toString();
  const changes: ChangeSpec[] = [];
  const cell = commit ? writeCell(text, tableFrom, renderedToSourceRow(at.row), at.col, state.input.value) : null;
  if (cell !== null) {
    changes.push(cell);
  }
  if (move?.kind === 'addRow') {
    const row = appendRow(text, tableFrom);
    if (row !== null) {
      changes.push(row);
    }
  }
  // Put the rendered content back first: without a change the widget is not redrawn.
  state.cell.classList.remove('lp-cell-editing');
  state.cell.replaceChildren(...state.rendered);
  if (changes.length > 0) {
    view.dispatch({ changes, userEvent: 'input.table', annotations: Transaction.addToHistory.of(true) });
  }
  if (move === null || move.kind === 'stay') {
    return;
  }
  if (move.kind === 'exit') {
    leaveTable(view, tableFrom, move.dir);
    return;
  }
  const widget = widgetAt(view, tableFrom);
  const target = move.kind === 'addRow' ? addedRowTarget(text, tableFrom, renderedSize(widget ?? state.cell)) : move;
  if (widget === null || !openCellEditor(view, widget, tableFrom, { row: target.row, col: target.col })) {
    view.focus();
  }
}

/** Where the editor opens in a row just added (req-597): the last row, in the cell after its id. */
function addedRowTarget(text: string, tableFrom: number, drawn: { rows: number; cols: number }): RenderedCell {
  const table = tableAt(text, tableFrom);
  return { row: drawn.rows - 1, col: table === null ? 0 : newRowStartCol(contentRows(table.rows), drawn.cols) };
}

/**
 * Focus back to the editor with the caret on the line above or below the
 * table, so its source stays hidden. A table at the document's edge gets
 * the missing line, as the arrow exits of `table-enter.ts` do.
 */
function leaveTable(view: EditorView, tableFrom: number, dir: 'above' | 'below'): void {
  const doc = view.state.doc;
  const table = tableAt(doc.toString(), tableFrom);
  if (table === null) {
    view.focus();
    return;
  }
  if (dir === 'above') {
    view.dispatch(
      table.from === 0
        ? { changes: { from: 0, insert: '\n' }, selection: { anchor: 0 }, scrollIntoView: true }
        : { selection: { anchor: table.from - 1 }, scrollIntoView: true },
    );
  } else {
    view.dispatch(
      table.to >= doc.length
        ? { changes: { from: doc.length, insert: '\n' }, selection: { anchor: doc.length + 1 }, scrollIntoView: true }
        : { selection: { anchor: table.to + 1 }, scrollIntoView: true },
    );
  }
  view.focus();
}
