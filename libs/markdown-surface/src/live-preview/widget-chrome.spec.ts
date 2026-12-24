// @vitest-environment jsdom
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { extendedMarkdown } from '../markdown-extensions';
import { livePreviewBlocks } from './block-render';
import { ignoreWidgetEvent } from './widget-chrome';

/** An event as CodeMirror sees it: only the target counts. */
const on = (target: Element): Event => ({ target }) as unknown as Event;
const boxed = (className: string): Element => {
  const box = document.createElement('span');
  box.className = className;
  return box.appendChild(document.createElement('b'));
};

describe('which widget clicks reach the editor', () => {
  it('lets a click on any error box through, a failed formula included', () => {
    for (const name of ['lp-mermaid-error', 'lp-pdf-error', 'lp-math-error']) {
      expect([name, ignoreWidgetEvent(on(boxed(name)))]).toEqual([name, false]);
    }
    expect(ignoreWidgetEvent(on(boxed('lp-math-typeset')))).toBe(true);
  });

  it('a click on a failed formula puts the caret into its source', async () => {
    const view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc: '$$\n\\nosuchcommand\n$$\n\ntext',
        selection: { anchor: 24 },
        extensions: [markdown({ base: markdownLanguage, extensions: extendedMarkdown }), livePreviewBlocks({ resolveImage: () => [] })],
      }),
    });
    try {
      const box = await vi.waitFor(() => view.dom.querySelector('.lp-math-error')!.closest('.lp-math-error')!);
      vi.spyOn(view, 'posAtDOM').mockReturnValue(0);
      box.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
      expect(view.state.selection.main.anchor).toBe(1);
    } finally {
      view.destroy();
    }
  });
});
