import { redo, undo } from '@codemirror/commands';
import { EditorState, Facet, Prec, StateEffect, StateField, type Extension, type StateCommand, type Transaction } from '@codemirror/state';
import { EditorView, keymap, type Command } from '@codemirror/view';

/**
 * Why a surface refuses typing (D-100). One `readOnly` flag could not tell
 * the reading view from the locks, and the reading view must replay its
 * own history while the locks must not:
 *
 * - `reading` — the reading view ('view' mode). The app's own controls still
 *   commit into the buffer while reading (a ticket header's title, a plugin
 *   frontmatter view), so undo and redo of the history work here.
 * - `help` — an in-app help document (ADR-0070): nothing is the user's to
 *   change or take back.
 * - `read-only` — a file outside every vault its plugin's route shows to read
 *   (SDK 1.179, a ticket's changed source file): no typing, no undo.
 * - `disabled` — a surface switched off like a disabled field (a composer
 *   with no note open, a plugin's read-only Markdown view).
 *
 * Any reason but `reading` refuses undo and redo; `reading` alone allows them.
 */
export type ReadOnlyReason = 'reading' | 'help' | 'read-only' | 'disabled';

/** The input locks a surface's owner sets on top of the mode. */
export type InputLockReason = Exclude<ReadOnlyReason, 'reading'>;

/** Every reason the surface holds right now; empty on an editable surface. */
export const readOnlyReason = Facet.define<ReadOnlyReason>();

/** What undo and redo may do on a state. */
export type HistoryVerdict = 'allowed' | 'reading' | 'refused';

export function historyVerdict(state: EditorState): HistoryVerdict {
  const reasons = state.facet(readOnlyReason);
  if (reasons.some((reason) => reason !== 'reading')) {
    return 'refused';
  }
  return reasons.length > 0 ? 'reading' : 'allowed';
}

const liftReadOnly = StateEffect.define<null>();

/**
 * True for exactly the one state a history replay starts from: the
 * transaction carrying {@link liftReadOnly} turns it on, the very next one
 * (the replay itself) turns it off again.
 */
const readOnlyLifted = StateField.define<boolean>({
  create: () => false,
  update: (_value, tr) => tr.effects.some((effect) => effect.is(liftReadOnly)),
});

/**
 * The reading view: no typing, `EditorState.readOnly` for every command and
 * click handler that asks it — except the one state a history replay starts
 * from. The content can hold focus (`tabindex`), so Ctrl+Z reaches the view
 * and the Edit menu can target it; the caret is not drawn.
 */
export const readingViewExtension: Extension = [
  readOnlyLifted,
  EditorView.editable.of(false),
  EditorState.readOnly.from(readOnlyLifted, (lifted) => !lifted),
  readOnlyReason.of('reading'),
  EditorView.contentAttributes.of({ tabindex: '0' }),
  EditorView.theme({ '.cm-cursorLayer': { display: 'none' } }),
];

/**
 * An owner's input lock: no typing, and the reason that refuses undo and redo. `read-only` also holds
 * `EditorState.readOnly`, so every command, drop, paste, replace and menu row that asks it leaves the text alone.
 */
export function inputLockExtension(reason: InputLockReason): Extension {
  const lock = [EditorView.editable.of(false), readOnlyReason.of(reason)];
  return reason === 'read-only' ? [...lock, EditorState.readOnly.of(true)] : lock;
}

function replayHistory(view: EditorView, command: StateCommand): boolean {
  const verdict = historyVerdict(view.state);
  if (verdict === 'refused') {
    return false;
  }
  if (verdict === 'allowed') {
    return command(view);
  }
  // Reading: lift the read-only state for one transaction, let the history
  // build its replay from there, and dispatch both as one update.
  const lift = view.state.update({ effects: liftReadOnly.of(null) });
  let replay: Transaction | null = null;
  const ran = command({
    state: lift.state,
    dispatch: (tr: Transaction) => {
      replay = tr;
    },
  });
  if (!ran || replay === null) {
    return false;
  }
  view.dispatch([lift, replay]);
  return true;
}

/** Undo by the surface's rule: in the reading view too, never under a lock. */
export const surfaceUndo: Command = (view) => replayHistory(view, undo);

/** Redo by the surface's rule: in the reading view too, never under a lock. */
export const surfaceRedo: Command = (view) => replayHistory(view, redo);

/**
 * Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z by the same rule, above `basicSetup`'s
 * history keymap. CodeMirror merges the bindings of one key and runs them in
 * order until one answers true, so a refused key answers true: CodeMirror's
 * own undo (which only asks `readOnly`, not set by the locks) never runs
 * under a lock.
 */
function historyKey(command: Command): Command {
  return (view) => command(view) || historyVerdict(view.state) === 'refused';
}

export const surfaceHistoryKeymap: Extension = Prec.high(
  keymap.of([
    { key: 'Mod-z', run: historyKey(surfaceUndo), preventDefault: true },
    { key: 'Mod-y', run: historyKey(surfaceRedo), preventDefault: true },
    { key: 'Mod-Shift-z', run: historyKey(surfaceRedo), preventDefault: true },
  ]),
);
