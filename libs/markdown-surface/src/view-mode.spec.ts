import { forceParsing } from '@codemirror/language';
import { EditorSelection } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

import { createMarkdownView } from './create-view';
import { setEditorFocus } from './live-preview/editor-focus';

/**
 * req-426: View mode does not react to the selection. Each construct is
 * rendered once, then the caret is put on every position of the note (a
 * click or an arrow key lands there): the content DOM must stay as it was.
 */
const CONSTRUCTS: Readonly<Record<string, string>> = {
  'list item with wrapped continuation': [
    '- Provide the repository and development tools',
    '  covers: git, Node, the editor',
    '',
    '  A paragraph inside the item that runs on.',
    '- Second item',
  ].join('\n'),
  'nested and ordered lists, tasks': ['1. One', '   - nested', '2. Two', '- [ ] open task', '- [x] done task'].join('\n'),
  headings: ['# Heading one', '', '## Heading two', '', 'Setext', '======'].join('\n'),
  'inline formatting and links': 'Some **bold**, *italic*, `code`, ~~gone~~, ==mark==, [a link](https://example.com) and [[Other note]] #tag.',
  quote: ['> A quote', '> over two lines'].join('\n'),
  callout: ['> [!note] Title', '> Body of the callout'].join('\n'),
  table: ['| A | B |', '|---|---|', '| 1 | 2 |'].join('\n'),
  'fenced code': ['```ts', 'const x = 1;', '```'].join('\n'),
  'rule and footnote': ['Text with a note[^1].', '', '---', '', '[^1]: The note.'].join('\n'),
  frontmatter: ['---', 'title: Demo', '---', '', 'Body'].join('\n'),
  'coloured spans (req-432)': ['Run [failed]{.red} and [kept **bold**]{.green}.', '', '| Phase | Outcome |', '|---|---|', '| build | [failed]{.red} |'].join('\n'),
  'image and math':['![alt](https://example.com/a.png)', '', '$$', 'a^2', '$$'].join('\n'),
};

/** The whole note parsed before a spec reads the DOM: the parser's own time budget runs out under load (D-195). */
function parsed(view: EditorView): EditorView {
  forceParsing(view, view.state.doc.length, Number.POSITIVE_INFINITY);
  return view;
}

/**
 * The content DOM as drawn. CodeMirror's own `cm-activeLine` follows the caret in every mode
 * and is transparent (`editor-theme.ts`, Mission Control's `.mdx-view`): it is no rendering.
 */
function contentHtml(content: HTMLElement): string {
  return content.innerHTML.replace(/ cm-activeLine/g, '');
}

describe('View mode ignores the selection (req-426)', () => {
  it('is a real check: Live Preview does reveal under the caret', () => {
    const parent = document.createElement('div');
    document.body.append(parent);
    // The caret starts on the plain line, then lands on the heading: its `# ` shows.
    const doc = 'A plain line\n\n# Heading';
    const handle = createMarkdownView({ parent, doc, mode: 'live', editable: true });
    // Live Preview reveals only while focused (owner request 2026-11-22).
    handle.view.dispatch({ effects: setEditorFocus.of(true) });
    const before = contentHtml(handle.view.contentDOM);
    handle.view.dispatch({ selection: EditorSelection.cursor(doc.length) });
    const after = contentHtml(handle.view.contentDOM);
    handle.destroy();
    parent.remove();
    expect(after).not.toBe(before);
  });

  it('draws the same note from the start on a machine too busy for any time budget (D-195)', () => {
    let now = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => (now += 1000));
    const parent = document.createElement('div');
    document.body.append(parent);
    const doc = CONSTRUCTS['list item with wrapped continuation']!;
    const handle = createMarkdownView({ parent, doc, mode: 'view', editable: false });
    const view = parsed(handle.view);
    vi.restoreAllMocks();
    const before = contentHtml(view.contentDOM);
    view.dispatch({ selection: EditorSelection.cursor(doc.length) });
    expect(contentHtml(view.contentDOM)).toBe(before);
    handle.destroy();
    parent.remove();
  });

  for (const [name, doc] of Object.entries(CONSTRUCTS)) {
    it(`keeps the DOM of ${name} as it is wherever the caret lands`, () => {
      const parent = document.createElement('div');
      document.body.append(parent);
      const handle = createMarkdownView({ parent, doc, mode: 'view', editable: false });
      const view = parsed(handle.view);
      expect(view.dom.classList.contains('cm-view')).toBe(true);
      const before = contentHtml(view.contentDOM);
      const changed: number[] = [];
      for (let pos = 0; pos <= view.state.doc.length; pos++) {
        view.dispatch({ selection: EditorSelection.cursor(pos) });
        if (contentHtml(view.contentDOM) !== before) {
          changed.push(pos);
        }
      }
      view.dispatch({ selection: EditorSelection.range(0, view.state.doc.length) });
      if (contentHtml(view.contentDOM) !== before) {
        changed.push(-1);
      }
      handle.destroy();
      parent.remove();
      expect(changed).toEqual([]);
    });
  }
});
