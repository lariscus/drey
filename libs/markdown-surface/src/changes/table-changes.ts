import type { EditorState } from '@codemirror/state';
import type { CellChange, ChangedPlace, TableColumnPart } from '../../../../shared/change-blocks';
import { changesConfig, shownChanges, visiblePlaces, type ChangesConfig, type ChangesMode } from './state';

/** The places inside one drawn table, as `drawTableChanges` needs them; read from the state before the widget is made. */

export interface ShownCell {
  readonly change: CellChange;
  /** What stands in the cell now: he may have typed in it since the comparison. */
  readonly text: string;
}

export interface ShownRow {
  readonly id: string;
  readonly change: ChangedPlace['change'];
  /** The drawn row (0: the header), `null` for a removed one. */
  readonly row: number | null;
  /** The drawn row a removed one stood after. */
  readonly after: number;
  readonly cells: readonly ShownCell[];
}

export interface ShownColumn {
  readonly id: string;
  readonly change: ChangedPlace['change'];
  readonly part: TableColumnPart;
}

export interface TableChanges {
  readonly mode: ChangesMode;
  readonly config: ChangesConfig;
  readonly rows: readonly ShownRow[];
  readonly columns: readonly ShownColumn[];
  /** The table as a whole is one place. */
  readonly whole: { readonly id: string; readonly change: ChangedPlace['change'] } | null;
  /** The same for the same drawing. */
  readonly key: string;
}

/** What changed in the table whose lines are `[from, to]`; `null` when nothing did, or nothing is shown. */
export function tableChangesAt(state: EditorState, from: number, to: number): TableChanges | null {
  const shown = state.field(shownChanges, false) ?? null;
  const config = state.facet(changesConfig);
  if (shown === null || config === null) {
    return null;
  }
  const rows: ShownRow[] = [];
  const columns: ShownColumn[] = [];
  let whole: TableChanges['whole'] = null;
  for (const place of visiblePlaces(shown)) {
    const { id, change, table } = place;
    if (table === null || table.type === 'whole') {
      if (place.shown.from <= from && place.shown.to >= to) {
        whole = { id, change };
      }
      // A row put away at the end stands on the line after the table.
    } else if (place.shown.from >= from && place.shown.from <= to + 1) {
      if (table.type === 'column') {
        columns.push({ id, change, part: table });
      } else {
        const cells = table.cells.map((cell) => ({ change: cell, text: state.sliceDoc(cell.from, cell.to).trim() }));
        rows.push({ id, change, row: table.row === null ? null : drawnRow(state, from, place.shown.from), after: table.after, cells });
      }
    }
  }
  if (rows.length === 0 && columns.length === 0 && whole === null) {
    return null;
  }
  const key = JSON.stringify([shown.mode, whole, rows.map((row) => [row.id, row.row, row.after]), columns.map((column) => column.id)]);
  return { mode: shown.mode, config, rows, columns, whole, key };
}

/** By the line it is on: a row he put in above moves it. The delimiter row is not drawn. */
function drawnRow(state: EditorState, tableFrom: number, at: number): number {
  const line = state.doc.lineAt(at).number - state.doc.lineAt(tableFrom).number;
  return line === 0 ? 0 : line - 1;
}
