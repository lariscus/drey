// @vitest-environment jsdom
import { copyLineDown, moveLineUp } from '@codemirror/commands';
import { replaceAll, replaceNext, search, SearchQuery, setSearchQuery } from '@codemirror/search';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { basicSetup } from 'codemirror';

import { inputLockExtension } from './read-only-reason';

/**
 * Review finding 1 of req-999: a read-only claimed file sits in source mode, so the lock alone
 * has to hold every command and handler that checks `EditorState.readOnly` -- replace, line moves, a drop.
 */
const TEXT = '<Window>\n  <Grid />\n</Window>\n';

function mount(locked: boolean): { view: EditorView; changes: number } {
  const parent = document.createElement('div');
  document.body.append(parent);
  const counted = { view: null as unknown as EditorView, changes: 0 };
  counted.view = new EditorView({
    parent,
    state: EditorState.create({
      doc: TEXT,
      extensions: [
        basicSetup,
        search(),
        locked ? inputLockExtension('read-only') : [],
        EditorView.updateListener.of((update) => {
          counted.changes += update.docChanged ? 1 : 0;
        }),
      ],
    }),
  });
  return counted;
}

function drop(view: EditorView, text: string): void {
  const event = new Event('drop', { bubbles: true, cancelable: true }) as Event & { dataTransfer: unknown; clientX: number; clientY: number };
  Object.assign(event, { dataTransfer: { files: [], getData: (type: string) => (type === 'Text' || type === 'text/plain' ? text : ''), types: ['text/plain'] }, clientX: 0, clientY: 0 });
  view.contentDOM.dispatchEvent(event);
}

describe('the read-only lock holds EditorState.readOnly (SDK 1.179)', () => {
  it('sets readOnly for the read-only reason only', () => {
    const { view } = mount(true);
    expect(view.state.readOnly).toBe(true);
    view.destroy();
    const plain = EditorState.create({ extensions: inputLockExtension('help') });
    expect(plain.readOnly).toBe(false);
  });

  it('Replace and Replace all change nothing', () => {
    const counted = mount(true);
    const { view } = counted;
    view.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: 'Grid', replace: 'Evil' })) });
    expect(replaceAll(view)).toBe(false);
    expect(replaceNext(view)).toBe(false);
    expect(view.state.doc.toString()).toBe(TEXT);
    expect(counted.changes).toBe(0);
    view.destroy();
  });

  it('Move line up and Duplicate selection change nothing', () => {
    const counted = mount(true);
    const { view } = counted;
    view.dispatch({ selection: { anchor: TEXT.indexOf('<Grid') } });
    expect(moveLineUp(view)).toBe(false);
    expect(copyLineDown(view)).toBe(false);
    expect(view.state.doc.toString()).toBe(TEXT);
    expect(counted.changes).toBe(0);
    view.destroy();
  });

  it('a dropped text changes nothing; an editable surface takes the drop and the replace', () => {
    const locked = mount(true);
    drop(locked.view, 'dropped');
    expect(locked.view.state.doc.toString()).toBe(TEXT);
    expect(locked.changes).toBe(0);
    locked.view.destroy();

    const open = mount(false);
    drop(open.view, 'dropped');
    expect(open.view.state.doc.toString()).toContain('dropped');
    open.view.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: 'Grid', replace: 'Evil' })) });
    expect(replaceAll(open.view)).toBe(true);
    expect(open.view.state.doc.toString()).toContain('Evil');
    open.view.destroy();
  });
});
