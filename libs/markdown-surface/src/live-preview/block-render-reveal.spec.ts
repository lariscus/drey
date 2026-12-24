import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { livePreviewBlocks } from './block-render';

/**
 * The `</>` button of a rendered image reveals its source on a click of the primary button only: a right-click
 * there opens the widget's context menu (the drawio plugin's *Edit diagram* reads the picture under it), so it
 * must leave the caret and the rendered picture where they are.
 */
describe('the View source button (clickToReveal)', () => {
  const DOC = 'intro\n\n![diagram](picture.drawio.svg)\n\nend';
  let view: EditorView | undefined;

  afterEach(() => {
    view?.destroy();
    view = undefined;
  });

  function makeView(): EditorView {
    view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc: DOC,
        selection: { anchor: DOC.length },
        extensions: [markdown({ base: markdownLanguage }), livePreviewBlocks({ resolveImage: (url) => [url] })],
      }),
    });
    return view;
  }

  function press(target: Element, button: number): void {
    target.dispatchEvent(new MouseEvent('mousedown', { button, bubbles: true, cancelable: true }));
  }

  it('reveals the source on a primary click', () => {
    const editor = makeView();
    const edit = editor.dom.querySelector('.lp-image .lp-edit');
    expect(edit).not.toBeNull();
    press(edit!, 0);
    expect(editor.state.selection.main.head).toBe(DOC.indexOf('![') + 1);
  });

  it('leaves the caret and the picture alone on a right-click', () => {
    const editor = makeView();
    const edit = editor.dom.querySelector('.lp-image .lp-edit');
    expect(edit).not.toBeNull();
    press(edit!, 2);
    expect(editor.state.selection.main.head).toBe(DOC.length);
    expect(editor.dom.querySelector('.lp-image .lp-edit')).not.toBeNull();
  });
});
