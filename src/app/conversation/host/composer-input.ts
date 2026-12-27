/**
 * The composer's input (req-938): a bare host CodeMirror view (`api.editor.cm`) — the `/` and `@` completions, Tab
 * takes a completion, Enter sends, Shift+Enter breaks the line, Escape stops a running turn, and files pasted or
 * dropped go to the conversation that stages them (req-945 B1). Split from `composer.ts` (review of B1).
 */
import type { CompletionSource } from '@codemirror/autocomplete';
import type { DreyPluginApi } from '../../../../shared/plugin-api/renderer';

/** The slice of a host CodeMirror view the composer touches. */
export interface ComposerView {
  destroy(): void;
  focus(): void;
  // Deliberately loose: the structural type must stay assignable from the real EditorView, whose dispatch is overloaded.
  dispatch(tr: unknown): void;
  /** Full content height in px — drives the auto-growing composer. */
  readonly contentHeight: number;
  /** `write` runs once the heights are measured again. */
  requestMeasure(request: { read(): void; write(): void }): void;
  state: { doc: { toString(): string; length: number }; selection: { main: { from: number; to: number } } };
}

/** What the input does on its keys and events. */
export interface InputHandlers {
  readonly placeholder: HTMLElement;
  readonly completions: readonly CompletionSource[];
  /** Files pasted or dropped; true when they were taken (the editor then inserts nothing). */
  stage(event: ClipboardEvent | DragEvent): boolean;
  /** `place`: where a place of the text before is now. */
  changed(text: string, place: (at: number) => number): void;
  /** He selected something, or moved the caret. */
  selecting(): void;
  send(): void;
  /** Escape: true when dictating or a turn was stopped (else the key is not the input's). */
  stop(): boolean;
}

/** The input in `parent`, or null where the host's CodeMirror cannot make one (the thread stays readable). */
export function mountInput(cm: DreyPluginApi['editor']['cm'], parent: HTMLElement, on: InputHandlers): ComposerView | null {
  try {
    const EditorView = cm.view.EditorView;
    return new EditorView({
      state: cm.state.EditorState.create({
        doc: '',
        extensions: [
          EditorView.theme({}, { dark: true }),
          EditorView.lineWrapping,
          cm.view.placeholder(() => on.placeholder),
          cm.view.keymap.of(cm.autocomplete.completionKeymap),
          cm.autocomplete.autocompletion({ override: [...on.completions] }),
          cm.view.keymap.of([{ key: 'Tab', run: cm.autocomplete.acceptCompletion }]), // i18n-ignore: a key name
          EditorView.domEventHandlers({
            paste: (event: ClipboardEvent) => on.stage(event),
            drop: (event: DragEvent) => on.stage(event),
          }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              on.changed(update.state.doc.toString(), (at) => update.changes.mapPos(at));
            } else if (update.transactions.some((one) => one.isUserEvent('select'))) {
              on.selecting();
            }
          }),
          cm.view.keymap.of([
            {
              key: 'Shift-Enter',
              run: (view) => {
                view.dispatch(view.state.replaceSelection('\n'));
                return true;
              },
            },
            { key: 'Enter', run: () => (on.send(), true) }, // i18n-ignore: a key name
            { key: 'Escape', run: () => on.stop() }, // i18n-ignore: a key name
          ]),
        ],
      }),
      parent,
    });
  } catch {
    return null;
  }
}
