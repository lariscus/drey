import { EditorState, Extension, StateEffect, StateField, Transaction } from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';

/**
 * Whether the editor has focus, as editor state: Live Preview reveals raw
 * Markdown around the selection only while this is true. An unfocused
 * editor still has a selection (line 1 by default), and without the gate a
 * heading at the top of every unfocused surface showed its `##`.
 */
export const setEditorFocus = StateEffect.define<boolean>();

export const editorFocused = StateField.define<boolean>({
  create: () => false,
  update: (value, tr) => {
    for (const effect of tr.effects) {
      if (effect.is(setEditorFocus)) {
        value = effect.value;
      }
    }
    return value;
  },
});

/**
 * The focus gate of a state. A state without the field (a bare state handed
 * to the pure decoration builders) has no focus tracking and reveals as
 * before.
 */
export function hasEditorFocus(state: EditorState): boolean {
  return state.field(editorFocused, false) ?? true;
}

/** True when `tr` flipped the focus gate (a rebuild trigger for the reveal layers). */
export function focusChanged(tr: Transaction): boolean {
  return tr.startState.field(editorFocused, false) !== tr.state.field(editorFocused, false);
}

/**
 * The field plus its wiring: CodeMirror's focus-change hook feeds it, and a
 * plugin reconciles it with the view's real focus after every update. The
 * hook alone misses two cases: the extension (re)configured into a view
 * that already has focus (a mode switch, `setState`), and a focus that an
 * ordinary update notices first -- CodeMirror then marks the focus as
 * reported and queues its focus transaction in a microtask, but drops it
 * when another dispatch lands before it (a note that opens and takes the
 * focus dispatches several), so the gate stayed off until the next focus
 * change.
 */
export function editorFocus(): Extension {
  return [
    editorFocused,
    EditorView.focusChangeEffect.of((_state, focusing) => setEditorFocus.of(focusing)),
    ViewPlugin.define((view) => {
      let queued = false;
      const reconcile = (): void => {
        if (queued || view.hasFocus === view.state.field(editorFocused, false)) {
          return;
        }
        queued = true;
        queueMicrotask(() => {
          queued = false;
          const focused = view.hasFocus;
          if (focused !== view.state.field(editorFocused, false)) {
            view.dispatch({ effects: setEditorFocus.of(focused) });
          }
        });
      };
      reconcile();
      return { update: reconcile };
    }),
  ];
}
