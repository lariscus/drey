import { indentLess, indentMore } from '@codemirror/commands';
import { EditorView } from '@codemirror/view';

import { applyAction, Edit, ToolbarAction } from './toolbar-commands';

/**
 * Applies one toolbar action to a CodeMirror view: reduce it to a single
 * change + selection (pure, `toolbar-commands.ts`), dispatch, and hand
 * focus back to the editor so typing continues where the action left the
 * caret. The one dispatch path behind the docked formatting bar (through
 * `MarkdownSurface`) and the strip in the editor context menu, which acts
 * on whichever view was right-clicked.
 */
export function dispatchToolbarAction(view: EditorView, action: ToolbarAction): void {
  if (view.state.readOnly) {
    return;
  }
  if (action.kind === 'indent') {
    (action.dir === 'more' ? indentMore : indentLess)(view);
    view.focus();
    return;
  }
  const { from, to } = view.state.selection.main;
  const edit = applyAction(view.state.doc.toString(), from, to, action);
  view.dispatch({
    changes: { from: edit.from, to: edit.to, insert: edit.insert },
    selection: { anchor: edit.selFrom, head: edit.selTo },
    scrollIntoView: true,
  });
  view.focus();
}

/** Dispatches one ready `Edit` (a table or link operation, req-468) the way a toolbar action lands. */
export function dispatchEdit(view: EditorView, edit: Edit): void {
  if (view.state.readOnly) {
    return;
  }
  view.dispatch({
    changes: { from: edit.from, to: edit.to, insert: edit.insert },
    selection: { anchor: edit.selFrom, head: edit.selTo },
    scrollIntoView: true,
  });
  view.focus();
}
