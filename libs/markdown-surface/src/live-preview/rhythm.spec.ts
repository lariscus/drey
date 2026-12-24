// @vitest-environment jsdom
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { markdown } from '@codemirror/lang-markdown';
import { describe, expect, it } from 'vitest';
import { documentRhythm } from './rhythm';

function classesOf(doc: string): string[] {
  const view = new EditorView({ state: EditorState.create({ doc, extensions: [markdown(), documentRhythm] }), parent: document.body });
  const classes = [...view.dom.querySelectorAll('.cm-line')].map((line) => line.className.replace(/cm-\w+/g, '').trim());
  view.destroy();
  return classes;
}

describe('documentRhythm', () => {
  it('names a heading by its level, and a blank line by what stands beside it', () => {
    expect(classesOf('# One\n\ntext\n\nmore\n\n### Three\ntext')).toEqual(['lp-head lp-head-1', 'lp-gap-head', '', 'lp-gap', '', 'lp-gap-head', 'lp-head lp-head-3', '']);
  });

  it('leaves the blank lines and the # comments of a code block alone', () => {
    expect(classesOf('text\n\n```sh\n# no heading\n\nls\n```')).toEqual(['', 'lp-gap', '', '', '', '', '']);
  });

  it('marks the blank line the caret stands in, so the first letter typed there moves nothing', () => {
    const view = new EditorView({ state: EditorState.create({ doc: 'text\n\nmore', selection: { anchor: 5 }, extensions: [markdown(), documentRhythm] }), parent: document.body });
    const classes = (): string[] => [...view.dom.querySelectorAll('.cm-line')].map((line) => line.className.replace(/cm-\w+/g, '').trim());
    expect(classes()).toEqual(['', 'lp-gap', '']); // nobody is in the editor: nothing is marked
    Object.defineProperty(view, 'hasFocus', { get: () => true }); // jsdom has no focus to give
    view.dispatch({ selection: { anchor: 0 } });
    view.dispatch({ selection: { anchor: 5 } });
    expect(classes()).toEqual(['', 'lp-gap lp-gap-caret', '']);
    view.dispatch({ selection: { anchor: 0 } });
    expect(classes()).toEqual(['', 'lp-gap', '']);
    view.destroy();
  });

  it('leaves the frontmatter alone', () => {
    expect(classesOf('---\ntitle: x\n---\n# One')).toEqual(['', '', '', 'lp-head lp-head-1']);
  });
});
