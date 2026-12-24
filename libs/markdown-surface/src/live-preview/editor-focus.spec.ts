// @vitest-environment jsdom
import { EditorSelection } from '@codemirror/state';

import { createMarkdownView, MarkdownViewHandle } from '../create-view';
import { editorFocused } from './editor-focus';

/**
 * Owner request 2026-11-22: Live Preview reveals raw Markdown around the
 * selection only while the editor has focus. An unfocused editor keeps its
 * caret on line 1, and a heading there showed its `##` on every surface.
 */
const DOC = ['## Who Tessa is', '', 'Some **bold** text.', '', '| A | B |', '|---|---|', '| 1 | 2 |'].join('\n');

let parent: HTMLElement;
let handle: MarkdownViewHandle;

/** CodeMirror reports a focus change after a 10 ms timer; the fake clock runs it. */
function settle(): void {
  vi.advanceTimersByTime(50);
}

function headingText(): string {
  return handle.view.contentDOM.querySelector('.cm-line')?.textContent ?? '';
}

function tableIsWidget(): boolean {
  return handle.view.contentDOM.querySelector('.lp-table') !== null;
}

beforeEach(() => {
  vi.useFakeTimers();
  parent = document.createElement('div');
  document.body.append(parent);
  handle = createMarkdownView({ parent, doc: DOC, mode: 'live', editable: true });
});

afterEach(() => {
  handle.destroy();
  parent.remove();
  vi.useRealTimers();
});

describe('Live Preview reveals only while focused', () => {
  it('renders the line under the caret when the editor has no focus', () => {
    expect(handle.view.state.selection.main.head).toBe(0);
    expect(handle.view.hasFocus).toBe(false);
    expect(headingText()).toBe('Who Tessa is');
  });

  it('keeps an unfocused editor unchanged wherever the caret lands', () => {
    const { view } = handle;
    const before = view.contentDOM.innerHTML.replace(/ cm-activeLine/g, '');
    const changed: number[] = [];
    for (let pos = 0; pos <= view.state.doc.length; pos++) {
      view.dispatch({ selection: EditorSelection.cursor(pos) });
      if (view.contentDOM.innerHTML.replace(/ cm-activeLine/g, '') !== before) {
        changed.push(pos);
      }
    }
    expect(changed).toEqual([]);
  });

  it('reveals the line under the caret on focus and conceals it again on blur', () => {
    handle.view.focus();
    settle();
    expect(handle.view.state.field(editorFocused)).toBe(true);
    expect(headingText()).toBe('## Who Tessa is');

    handle.view.contentDOM.blur();
    settle();
    expect(handle.view.state.field(editorFocused)).toBe(false);
    expect(headingText()).toBe('Who Tessa is');
  });

  it('turns the gate on when an ordinary update notices the focus before the focus event', async () => {
    // A note that opens and takes the focus: the first dispatch after
    // `focus()` marks the focus as reported and queues CodeMirror's focus
    // transaction in a microtask; the second dispatch drops it.
    handle.view.focus();
    handle.view.dispatch({ selection: EditorSelection.cursor(1) });
    handle.view.dispatch({ selection: EditorSelection.cursor(0) });
    await Promise.resolve();
    await Promise.resolve();
    settle();
    expect(handle.view.hasFocus).toBe(true);
    expect(handle.view.state.field(editorFocused)).toBe(true);
    expect(headingText()).toBe('## Who Tessa is');
  });

  it('opens a table to its source only while focused', () => {
    const inTable = DOC.indexOf('| 1');
    handle.view.dispatch({ selection: EditorSelection.cursor(inTable) });
    expect(tableIsWidget()).toBe(true);

    handle.view.focus();
    settle();
    expect(tableIsWidget()).toBe(false);

    handle.view.contentDOM.blur();
    settle();
    expect(tableIsWidget()).toBe(true);
  });

  it('reveals at once when Live Preview is switched on in an editor that has focus', async () => {
    handle.setMode('source');
    handle.view.focus();
    settle();
    handle.setMode('live');
    await Promise.resolve();
    expect(headingText()).toBe('## Who Tessa is');
  });
});
