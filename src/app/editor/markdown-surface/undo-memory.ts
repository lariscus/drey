import { historyField } from '@codemirror/commands';
import type { EditorState, Extension } from '@codemirror/state';
import { wideTables } from '@markdown-surface/live-preview/table-width';
import type { UndoMemory } from '../../services/caret-memory';

/** The undo history of `state`, and which tables stand wider, to go on with in another editor. */
export function undoOf(state: EditorState): UndoMemory | undefined {
  const history: unknown = state.field(historyField, false);
  return history === undefined ? undefined : { text: state.doc, history, wideTables: state.field(wideTables, false) };
}

/** Starts a state of `text` with what `undo` holds; with nothing when that belongs to another text. */
export function undoFrom(undo: UndoMemory | undefined, text: string): Extension {
  if (undo === undefined || undo.text.toString() !== text) {
    return [];
  }
  const wide = undo.wideTables;
  return [historyField.init(() => undo.history), wide === undefined ? [] : wideTables.init(() => wide)];
}
