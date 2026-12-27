import { type ChangeDesc, Facet, StateEffect, StateField, type EditorState } from '@codemirror/state';
import type { DecorationSet } from '@codemirror/view';
import { narrowedChanges } from '../live-preview/table-width';
import type { CellChange, ChangedPlace, TextSpan, WordPiece } from '../../../../shared/change-blocks';

/**
 * What the surface shows of the changes of a note: the places that differ from the text before, and how. The host
 * compares and sets them (`showChanges`); while he types they move along with the text until the host sets them anew.
 */

/** `result`: the note as it is, with a bar beside each place. `changes`: old and new at the place. */
export type ChangesMode = 'result' | 'changes';

export interface ShownChanges {
  readonly places: readonly ChangedPlace[];
  readonly mode: ChangesMode;
}

/** The words of the drawing, from the host's catalog. */
export interface ChangesLabels {
  /** Above the old text of a place that stands in full. */
  readonly before: string;
  /** Above the new one. */
  readonly now: string;
  /** What the plus says to a screen reader. */
  readonly added: string;
  /** What the minus says to a screen reader. */
  readonly removed: string;
  /** The name of the button that takes one place back; `column`: the header of the table column it is about. */
  undo(column: string | null): string;
}

export interface ChangesConfig {
  readonly labels: ChangesLabels;
  /** One place's button was pressed. */
  onUndo(id: string): void;
}

export const changesConfig = Facet.define<ChangesConfig, ChangesConfig | null>({ combine: (values) => values[0] ?? null });

/**
 * The blocks this surface draws as widgets instead of lines (tables, diagrams, formulas, HTML): what stands in one is
 * marked by the widget, or beside it. `null` where every block is text (Source mode).
 */
export const drawnBlocks = Facet.define<DecorationSet, readonly DecorationSet[] | null>({ combine: (values) => (values.length === 0 ? null : values) });

export const setShownChanges = StateEffect.define<ShownChanges | null>();

export const shownChanges = StateField.define<ShownChanges | null>({
  create: () => null,
  update(value, tr) {
    let next = value;
    if (next !== null && tr.docChanged) {
      const changes = narrowedChanges(tr);
      next = { mode: next.mode, places: next.places.map((place) => mapPlace(place, changes)) };
    }
    for (const effect of tr.effects) {
      if (effect.is(setShownChanges)) {
        next = effect.value;
      }
    }
    return next;
  },
});

/** The places to draw: the quiet ones say nothing. */
export function visiblePlaces(shown: ShownChanges): readonly ChangedPlace[] {
  return shown.places.filter((place) => !place.quiet);
}

/** Whether a widget stands for the text at `span`. */
export function drawnAsWidget(state: EditorState, span: TextSpan): boolean {
  return drawnBlockAt(state, span) !== null;
}

/** The lines of the widget that stands for the text at `span`. */
export function drawnBlockAt(state: EditorState, span: TextSpan): TextSpan | null {
  let found: TextSpan | null = null;
  for (const set of state.facet(drawnBlocks) ?? []) {
    set.between(span.from, span.to, (from, to, value) => {
      if (value.spec['block'] === true && from <= span.from && to >= span.to && to > from) {
        found = { from, to };
        return false;
      }
      return undefined;
    });
  }
  return found;
}

/** What is typed at the edge of a stretch belongs to it; a point stays before what follows it. */
export function mapSpan<T extends TextSpan>(span: T, changes: ChangeDesc): T {
  const from = changes.mapPos(span.from, span.from === span.to ? 1 : -1);
  return { ...span, from, to: Math.max(from, changes.mapPos(span.to, 1)) };
}

function mapPiece(piece: WordPiece, changes: ChangeDesc): WordPiece {
  // His own words beside a new one are not new words of the change.
  const from = changes.mapPos(piece.from, piece.from === piece.to ? -1 : 1);
  return { ...piece, from, to: Math.max(from, changes.mapPos(piece.to, -1)) };
}

export function mapPlace(place: ChangedPlace, changes: ChangeDesc): ChangedPlace {
  const { table } = place;
  const cell = (at: CellChange): CellChange => ({ ...mapSpan(at, changes), pieces: at.pieces?.map((piece) => mapPiece(piece, changes)) ?? null });
  return {
    ...mapSpan(place, changes),
    shown: mapSpan(place.shown, changes),
    pieces: place.pieces?.map((piece) => mapPiece(piece, changes)) ?? null,
    undo: place.undo.map((edit) => mapSpan(edit, changes)),
    table: table?.type === 'row' ? { ...table, cells: table.cells.map(cell) } : table,
  };
}
