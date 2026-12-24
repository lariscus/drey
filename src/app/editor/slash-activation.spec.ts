import { acceptCompletion, autocompletion, completionStatus } from '@codemirror/autocomplete';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { describe, expect, it } from 'vitest';

import { makeSlashCommandSource } from './slash-commands';
import { makeWordCompletionSource } from './word-completion';

// The source as it is without the built-in Entry block.
const slashCommandSource = makeSlashCommandSource();

/**
 * Activation regression tests: a REAL EditorView with the real
 * autocompletion machinery. The unit spec stubs `CompletionContext` and
 * cannot see activation problems -- the `filter: false` requirement (the
 * popup opens even though no label contains the `/` query) only shows
 * here. Autocompletion only activates on transactions carrying a user
 * event, so every typed dispatch sets `userEvent: 'input.type'`.
 */
describe('slash dialog activation (real view)', () => {
  function type(view: EditorView, text: string): void {
    for (const ch of text) {
      view.dispatch({
        changes: { from: view.state.selection.main.head, insert: ch },
        selection: { anchor: view.state.selection.main.head + 1 },
        userEvent: 'input.type',
      });
    }
  }

  /**
   * The completion machinery's answer to what was typed last: a typed
   * character turns the sources pending, and the transaction that opens the
   * list (or the one in which every source declined) ends that. Awaited
   * through the view's own update, not a clock -- the activation delay and
   * the query take as long as the machine lets them.
   */
  let onUpdate: (() => void) | null = null;
  const updates = EditorView.updateListener.of(() => onUpdate?.());

  function answered(view: EditorView): Promise<void> {
    const done = (): boolean => completionStatus(view.state) !== 'pending';
    if (done()) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      onUpdate = () => {
        if (done()) {
          onUpdate = null;
          resolve();
        }
      };
    });
  }

  function mount(doc: string, caret: number, source: 'slash' | 'word'): EditorView {
    return new EditorView({
      state: EditorState.create({
        doc,
        selection: { anchor: caret },
        extensions: [
          markdown({ base: markdownLanguage, completeHTMLTags: false }),
          markdownLanguage.data.of({
            autocomplete: source === 'slash' ? slashCommandSource : makeWordCompletionSource(),
          }),
          autocompletion({ activateOnTyping: true }),
          updates,
        ],
      }),
      parent: document.body,
    });
  }

  it('opens the popup on a bare slash at an empty line start', async () => {
    const view = mount('a\n\nb\n', 2, 'slash');
    try {
      type(view, '/');
      await answered(view);
      expect(view.dom.querySelector('.cm-tooltip-autocomplete')).toBeTruthy();
    } finally {
      view.destroy();
    }
  });

  it('stays silent for a slash after a word character, then narrows while typing', async () => {
    const view = mount('a\n\nb\n', 2, 'slash');
    try {
      type(view, 'and/o');
      expect(completionStatus(view.state)).toBe('pending'); // the source is asked, so the silence below is its answer
      await answered(view);
      expect(view.dom.querySelector('.cm-tooltip-autocomplete')).toBeNull();

      // Fresh line, `/head` -> only the headings.
      view.dispatch({ selection: { anchor: 0 } });
      type(view, '\n/head');
      await answered(view);
      const items = [
        ...(view.dom.querySelectorAll('.cm-tooltip-autocomplete ul > li') ?? []),
      ].map((li) => li.textContent ?? '');
      expect(items).toEqual(['Heading 1', 'Heading 2', 'Heading 3']);
    } finally {
      view.destroy();
    }
  });

  it('control: the word-completion popup opens in this harness (harness sanity)', async () => {
    const view = mount('a\n\nsailing boat\n', 13, 'word');
    try {
      type(view, 'sail');
      await answered(view);
      expect(view.dom.querySelector('.cm-tooltip-autocomplete')).toBeTruthy();
    } finally {
      view.destroy();
    }
  });

  it("lists Formatting toolbar where the strip's door is handed in; picking it cuts the command and turns the pin (req-728)", async () => {
    let turns = 0;
    const view = new EditorView({
      state: EditorState.create({
        doc: 'a\n\nb\n',
        selection: { anchor: 2 },
        extensions: [
          markdown({ base: markdownLanguage, completeHTMLTags: false }),
          markdownLanguage.data.of({
            autocomplete: makeSlashCommandSource({
              formattingToolbar: {
                pinned: () => false,
                label: 'Formatting toolbar',
                pinDetail: 'Pin the formatting toolbar',
                unpinDetail: 'Hide the strip from the meta bar',
                toggle: () => (turns += 1),
              },
            }),
          }),
          // No interaction delay: CodeMirror refuses to accept a completion in the first 75 ms
          // after its list opened (a guard against a key meant for the text). That is a clock
          // against a person's reflexes; here the list is accepted the moment it is there.
          autocompletion({ activateOnTyping: true, interactionDelay: 0 }),
          updates,
        ],
      }),
      parent: document.body,
    });
    try {
      type(view, '/forma');
      await answered(view);
      const items = [...(view.dom.querySelectorAll('.cm-tooltip-autocomplete ul > li') ?? [])].map((li) => li.textContent ?? '');
      expect(items).toHaveLength(1);
      expect(items[0]).toContain('Formatting toolbar');
      expect(items[0]).toContain('Pin the formatting toolbar');

      // Enter on the selected row: the typed command goes, the note is as it was, the strip's pin turned.
      expect(acceptCompletion(view)).toBe(true);
      expect(view.state.doc.toString()).toBe('a\n\nb\n');
      expect(turns).toBe(1);
    } finally {
      view.destroy();
    }
  });
});
