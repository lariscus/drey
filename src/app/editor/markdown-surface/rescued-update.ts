import { EditorState, type Extension, type StateEffect, type Transaction } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

export interface RescueHooks {
  /** The extensions of a fresh state, in the configuration `previous` had. */
  readonly extensions: (previous: EditorState) => Extension;
  /** The text a rescued edit left in the view: the view's own update listeners never heard of it. */
  readonly edited: (text: string) => void;
  readonly failed: (error: unknown) => void;
}

/**
 * Applies `transactions` to `view`. An extension that throws on the way must not cost the edit: CodeMirror drops such a
 * transaction while the browser has already put the letter on the screen, and every later one fails the same way. The
 * text then goes into a fresh state, without the extensions' broken memory (and without the undo history).
 */
export function updateOrRescue(view: EditorView, transactions: readonly Transaction[], hooks: RescueHooks): void {
  const start = view.state;
  try {
    view.update(transactions);
  } catch (error) {
    const last = transactions.at(-1);
    if (last === undefined || !continues(start, transactions)) {
      throw error; // built on another state: its text is not this view's
    }
    const fresh = (): void =>
      view.setState(EditorState.create({ doc: last.newDoc, selection: last.newSelection, extensions: hooks.extensions(view.state) }));
    fresh();
    const effects: StateEffect<unknown>[] = transactions.flatMap((tr) => [...tr.effects]);
    if (effects.length > 0) {
      try {
        view.update([view.state.update({ effects })]); // a mode or a lock switched in the same step still counts
      } catch {
        fresh();
      }
    }
    hooks.failed(error);
    if (!last.newDoc.eq(start.doc)) {
      hooks.edited(last.newDoc.toString());
    }
  }
}

/** Whether the transactions build on `start`, one on the other. */
function continues(start: EditorState, transactions: readonly Transaction[]): boolean {
  return transactions.every((tr, i) => tr.startState === (i === 0 ? start : transactions[i - 1]!.state));
}
