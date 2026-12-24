// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { editorStructure } from './editor-theme';

/**
 * D-123: the wrapping text column is a flex item of `.cm-scroller`. With the default `min-width: auto` it could not
 * shrink below its min-content width, and after a dock drag that sometimes still held the width from before the
 * drag — a sideways scrollbar that stayed. The structure theme lets the wrapping column shrink to its pane.
 */
describe('editorStructure (D-123)', () => {
  let view: EditorView | null = null;
  afterEach(() => {
    view?.destroy();
    view = null;
  });

  const mount = (wrapping: boolean): HTMLElement => {
    const parent = document.createElement('div');
    document.body.append(parent);
    view = new EditorView({ state: EditorState.create({ doc: 'text', extensions: [editorStructure, ...(wrapping ? [EditorView.lineWrapping] : [])] }), parent });
    return view.contentDOM;
  };

  it('lets the wrapping column shrink below its min-content width', () => {
    expect(getComputedStyle(mount(true)).minWidth).toBe('0px');
  });

  it('leaves a column without wrapping at its default', () => {
    expect(getComputedStyle(mount(false)).minWidth).not.toBe('0px');
  });
});
