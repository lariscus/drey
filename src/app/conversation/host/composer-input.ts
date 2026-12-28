/**
 * The composer's input (req-938): a bare host CodeMirror view (`api.editor.cm`) — the `/` and `@` completions, Tab
 * takes a completion, Enter sends, Shift+Enter breaks the line, Escape stops a running turn, and files pasted or
 * dropped go to the conversation that stages them (req-945 B1). Split from `composer.ts` (review of B1).
 */
import type { CompletionSource } from '@codemirror/autocomplete';
import type { EditorView as View, ViewUpdate } from '@codemirror/view';
import type { DreyPluginApi } from '../../../../shared/plugin-api/renderer';
import { FieldWords, type TypedWords } from './typed-words';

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
  readonly words: TypedWords;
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

/**
 * Enter on a `/word` whose list is still being put together: it is kept until the list is there and takes its entry
 * then. Only the word itself ends the wait, so half a `/word` never goes out as a message.
 */
function enterForSlash({ acceptCompletion, completionStatus }: DreyPluginApi['editor']['cm']['autocomplete']): { hold(view: View): boolean; follow(update: ViewUpdate): void } {
  let held: string | null = null;
  return {
    hold(view) {
      const text = view.state.doc.toString();
      if (!/^\/\S*$/.test(text) || completionStatus(view.state) !== 'pending') {
        return false;
      }
      held = text;
      return true;
    },
    follow({ view, state }) {
      if (held !== null && held !== state.doc.toString()) {
        held = null;
      }
      if (held !== null && completionStatus(state) !== 'pending') {
        held = null;
        queueMicrotask(() => acceptCompletion(view)); // a view takes no change while it tells of one
      }
    },
  };
}

/** The input in `parent`, or null where the host's CodeMirror cannot make one (the thread stays readable). */
export function mountInput(cm: DreyPluginApi['editor']['cm'], parent: HTMLElement, on: InputHandlers): ComposerView | null {
  try {
    const EditorView = cm.view.EditorView;
    const slash = enterForSlash(cm.autocomplete);
    const words = new FieldWords(on.words);
    return new EditorView({
      state: cm.state.EditorState.create({
        doc: '',
        extensions: [
          EditorView.theme({}, { dark: true }),
          EditorView.lineWrapping,
          cm.view.placeholder(() => on.placeholder),
          cm.view.keymap.of(cm.autocomplete.completionKeymap),
          cm.autocomplete.autocompletion({ override: [...on.completions], interactionDelay: 0 }), // an Enter right after the list opened is meant for it
          cm.view.keymap.of([{ key: 'Tab', run: cm.autocomplete.acceptCompletion }]), // i18n-ignore: a key name
          EditorView.domEventHandlers({
            paste: (event: ClipboardEvent) => on.stage(event),
            drop: (event: DragEvent) => on.stage(event),
          }),
          cm.view.ViewPlugin.define((view) => ({ update: (update: ViewUpdate) => words.follow(update), destroy: () => words.keep(view.state.doc.toString()) })),
          EditorView.updateListener.of((update) => {
            slash.follow(update);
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
            { key: 'Enter', run: (view) => slash.hold(view) || (on.send(), true) }, // i18n-ignore: a key name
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
