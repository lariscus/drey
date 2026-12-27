import type { EditorState } from '@codemirror/state';

/** The rows of a drawn table: which one a line of the source is, and where a row or a cell is put in. */

/** By the line it is on: a row he put in above moves it. The delimiter row is not drawn. */
export function drawnRow(state: EditorState, tableFrom: number, at: number): number {
  const line = state.doc.lineAt(at).number - state.doc.lineAt(tableFrom).number;
  return line === 0 ? 0 : line - 1;
}

/** Under `previous`, else under the row `after`. */
export function putRow(rows: readonly HTMLTableRowElement[], previous: HTMLTableRowElement | undefined, after: number, element: HTMLTableRowElement): void {
  const at = previous ?? rows[Math.min(after, rows.length - 1)];
  const head = at?.closest('thead') ?? null;
  if (head === null) {
    at?.after(element);
    return;
  }
  // Under the header: the first row of the body, which a table of one row does not have.
  const table = head.parentElement as HTMLTableElement;
  (table.tBodies[0] ?? table.createTBody()).prepend(element);
}

/** After the cell of column `after`, behind what was put there before it. */
export function putCell(row: readonly HTMLTableCellElement[], after: number, cell: HTMLTableCellElement): void {
  const own = row[after];
  if (own === undefined) {
    row[0]?.before(cell);
    return;
  }
  let at: Element = own;
  while (at.nextElementSibling?.classList.contains('cm-change-col-gone')) {
    at = at.nextElementSibling;
  }
  at.after(cell);
}
