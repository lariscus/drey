// @vitest-environment jsdom
import { history, undo } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { addMermaidButtons, type MermaidButton, type MermaidPlace } from './mermaid-buttons';

const BLOCK = '```mermaid\ngraph LR\n```';
const TEXT = `# What decides\n\n${BLOCK}\n\nAfter.\n`;

describe('a button at a Mermaid block', () => {
  function drawn(refusal: string | null = null): { view: EditorView; button: HTMLButtonElement; places: MermaidPlace[] } {
    const view = new EditorView({ parent: document.body, state: EditorState.create({ doc: TEXT, extensions: [markdown(), history()] }) });
    const [wrap, tools] = [document.createElement('div'), document.createElement('span')];
    wrap.append(tools);
    view.dom.append(wrap);
    vi.spyOn(view, 'posAtDOM').mockReturnValue(TEXT.indexOf('```'));
    const places: MermaidPlace[] = [];
    const action: MermaidButton = { title: 'Edit', icon: () => document.createElement('i'), refusal: () => refusal, run: (place) => places.push(place) };
    addMermaidButtons(tools, wrap, view, { source: 'graph LR', mistake: null, buttons: () => [action] });
    return { view, button: tools.querySelector('button')!, places };
  }
  afterEach(() => document.body.replaceChildren());

  it('puts something in the whole block\u2019s place, and one Undo brings it back', () => {
    const { view, button, places } = drawn();
    button.click();
    view.dispatch({ changes: { from: 0, insert: 'typed meanwhile\n\n' } });
    expect(places[0]!.replace('![diagram](a.svg)')).toBe(true);
    expect(view.state.doc.toString()).toBe(`typed meanwhile\n\n${TEXT.replace(BLOCK, '![diagram](a.svg)')}`);
    undo(view);
    expect(view.state.doc.toString()).toBe(`typed meanwhile\n\n${TEXT}`);
  });

  it('leaves a block alone that was changed meanwhile', () => {
    const { view, button, places } = drawn();
    button.click();
    view.dispatch({ changes: { from: TEXT.indexOf('LR'), to: TEXT.indexOf('LR') + 2, insert: 'TD' } });
    const now = view.state.doc.toString();
    expect(places[0]!.replace('![diagram](a.svg)')).toBe(false);
    expect(view.state.doc.toString()).toBe(now);
  });

  it('stays, greyed, with the reason when it cannot be used', () => {
    const { button, places } = drawn('Save the note first.');
    button.click();
    expect([places.length, button.getAttribute('aria-disabled'), button.title]).toEqual([0, 'true', 'Save the note first.']);
  });
});
