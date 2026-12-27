// @vitest-environment jsdom
import { autocompletion, currentCompletions, startCompletion } from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { mentionCompletion } from './mention-completion';

describe('the @ list in a composer', () => {
  it('keeps the rows its sources give: the @ is no part of a name', async () => {
    const api = { conversations: { mentions: () => Promise.resolve([{ label: '\u00dcberweisung.md', attachment: { kind: 'file' as const, path: 'x.md' } }]) } };
    const source = mentionCompletion(api as never, () => ({}) as never, () => undefined);
    const view = new EditorView({ parent: document.body, state: EditorState.create({ doc: '@uber', selection: { anchor: 5 }, extensions: [autocompletion({ override: [source] })] }) });
    view.focus();
    startCompletion(view);
    await vi.waitFor(() => expect(currentCompletions(view.state).map((option) => option.label)).toEqual(['\u00dcberweisung.md']));
    view.destroy();
  });
});
