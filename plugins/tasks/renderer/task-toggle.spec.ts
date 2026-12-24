import type { EditorView } from '@codemirror/view';
import type { CodeMirrorModules } from '../../../shared/plugin-api/renderer';
import { toggleTaskDone } from './task-toggle';

/** D-100: the reading view can hold focus now, so Mod+Enter must not toggle a box there. */
describe('toggleTaskDone on a read-only surface (D-100)', () => {
  it('refuses before it reads the selection or dispatches', () => {
    const dispatch = vi.fn();
    const view = { state: { readOnly: true }, dispatch } as unknown as EditorView;
    expect(toggleTaskDone({} as CodeMirrorModules, view)).toBe(false);
    expect(dispatch).not.toHaveBeenCalled();
  });
});
