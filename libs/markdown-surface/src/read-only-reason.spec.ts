// @vitest-environment jsdom
import { deleteCharBackward, insertNewlineAndIndent, undo } from '@codemirror/commands';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { EditorView, runScopeHandlers } from '@codemirror/view';
import { basicSetup } from 'codemirror';

import {
  historyVerdict,
  inputLockExtension,
  readingViewExtension,
  surfaceHistoryKeymap,
  surfaceRedo,
  surfaceUndo,
} from './read-only-reason';

/**
 * D-100: the reading view replays the history its own controls wrote (a
 * ticket header's title), an input lock and a help document
 * (ADR-0070) refuse it, and the reading view still takes no typing.
 */
const FRONTMATTER = '---\ntitle: Old title\n---\n\nBody';
const RETITLED = '---\ntitle: New title\n---\n\nBody';

function mount(locks: Extension = []): { view: EditorView; lock: Compartment; reading: Compartment } {
  const lock = new Compartment();
  const reading = new Compartment();
  const parent = document.createElement('div');
  document.body.append(parent);
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: FRONTMATTER,
      extensions: [surfaceHistoryKeymap, basicSetup, reading.of(readingViewExtension), lock.of(locks)],
    }),
  });
  return { view, lock, reading };
}

/** The ticket header's commit (`ticket-header.ts`): the frontmatter replaced as one change. */
function retitle(view: EditorView): void {
  const end = view.state.doc.toString().indexOf('\n---') + 4;
  view.dispatch({ changes: { from: 0, to: end, insert: RETITLED.slice(0, RETITLED.indexOf('\n---') + 4) }, userEvent: 'input.ticket-header' });
}

function press(view: EditorView, key: string, mods: { shift?: boolean } = {}): boolean {
  const event = new KeyboardEvent('keydown', { key, keyCode: key.toUpperCase().charCodeAt(0), ctrlKey: true, shiftKey: mods.shift === true, bubbles: true, cancelable: true });
  return runScopeHandlers(view, event, 'editor');
}

describe('undo and redo by the read-only reason (D-100)', () => {
  it('CodeMirror alone refuses undo in the reading view: the defect', () => {
    const { view } = mount();
    retitle(view);
    expect(undo(view)).toBe(false);
    expect(view.state.doc.toString()).toBe(RETITLED);
    view.destroy();
  });

  it('a title changed in the reading view comes back with undo and goes again with redo', () => {
    const { view } = mount();
    retitle(view);
    expect(historyVerdict(view.state)).toBe('reading');
    expect(surfaceUndo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe(FRONTMATTER);
    expect(surfaceRedo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe(RETITLED);
    view.destroy();
  });

  it('Ctrl+Z and Ctrl+Y (and Ctrl+Shift+Z) do the same in the reading view', () => {
    const { view } = mount();
    retitle(view);
    expect(press(view, 'z')).toBe(true);
    expect(view.state.doc.toString()).toBe(FRONTMATTER);
    expect(press(view, 'y')).toBe(true);
    expect(view.state.doc.toString()).toBe(RETITLED);
    press(view, 'z');
    expect(press(view, 'Z', { shift: true })).toBe(true);
    expect(view.state.doc.toString()).toBe(RETITLED);
    view.destroy();
  });

  it('the reading view stays read-only around a replay and takes no typing', () => {
    const { view } = mount();
    retitle(view);
    surfaceUndo(view);
    expect(view.state.readOnly).toBe(true);
    expect(view.state.facet(EditorView.editable)).toBe(false);
    expect(view.contentDOM.getAttribute('contenteditable')).toBe('false');
    expect(insertNewlineAndIndent(view)).toBe(false);
    expect(deleteCharBackward(view)).toBe(false);
    expect(view.state.doc.toString()).toBe(FRONTMATTER);
    view.destroy();
  });

  it('the reading view can hold focus, so the keys reach it', () => {
    const { view } = mount();
    expect(view.contentDOM.getAttribute('tabindex')).toBe('0');
    view.destroy();
  });

  it('undo stays refused under an input lock, menu and keys alike', () => {
    // Outside the reading view: Live Preview, editable off, programmatic changes flowing.
    const { view, reading } = mount(inputLockExtension('disabled'));
    view.dispatch({ effects: reading.reconfigure([]) });
    retitle(view); // stands for a programmatic change
    expect(view.state.readOnly).toBe(false);
    expect(historyVerdict(view.state)).toBe('refused');
    expect(surfaceUndo(view)).toBe(false);
    expect(press(view, 'z')).toBe(true); // swallowed: basicSetup's undo never runs
    expect(view.state.doc.toString()).toBe(RETITLED);
    view.destroy();
  });

  it('undo stays refused in a help document, in the reading view too', () => {
    const { view } = mount(inputLockExtension('help'));
    retitle(view);
    expect(surfaceUndo(view)).toBe(false);
    expect(press(view, 'z')).toBe(true);
    expect(view.state.doc.toString()).toBe(RETITLED);
    view.destroy();
  });

  it('a read-only file takes no typing and refuses undo (SDK 1.179)', () => {
    const { view } = mount(inputLockExtension('read-only'));
    expect(view.state.facet(EditorView.editable)).toBe(false);
    retitle(view);
    expect(surfaceUndo(view)).toBe(false);
    expect(view.state.doc.toString()).toBe(RETITLED);
    view.destroy();
  });

  it('a switched-off surface refuses it, and an editable one undoes as before', () => {
    const disabled = mount(inputLockExtension('disabled'));
    retitle(disabled.view);
    expect(surfaceUndo(disabled.view)).toBe(false);
    disabled.view.destroy();

    const { view, reading } = mount();
    view.dispatch({ effects: reading.reconfigure([]) });
    retitle(view);
    expect(historyVerdict(view.state)).toBe('allowed');
    expect(surfaceUndo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe(FRONTMATTER);
    view.destroy();
  });

  it('the lock lifted, the history is the user\'s again', () => {
    const { view, lock } = mount(inputLockExtension('disabled'));
    retitle(view);
    view.dispatch({ effects: lock.reconfigure([]) });
    expect(surfaceUndo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe(FRONTMATTER);
    view.destroy();
  });
});
