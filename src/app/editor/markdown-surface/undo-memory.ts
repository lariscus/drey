import { historyField } from '@codemirror/commands';
import type { EditorState, Extension } from '@codemirror/state';
import type { UndoMemory } from '../../services/caret-memory';

/** The undo history of `state`, to go on with in another editor. */
export function undoOf(state: EditorState): UndoMemory | undefined {
  const history: unknown = state.field(historyField, false);
  return history === undefined ? undefined : { text: state.doc, history };
}

/** Starts a state of `text` with the history `undo`; with nothing when that belongs to another text. */
export function undoFrom(undo: UndoMemory | undefined, text: string): Extension {
  return undo !== undefined && undo.text.toString() === text ? historyField.init(() => undo.history) : [];
}
