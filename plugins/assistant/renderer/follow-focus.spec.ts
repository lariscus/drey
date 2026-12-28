import { describe, expect, it, vi } from 'vitest';
import type { DreyPluginApi, FocusDocument } from '../../../shared/plugin-api/renderer';
import { followFocus } from './follow-focus';
import type { MessageParts } from './message-parts.js';

/** SDK 1.179 (req-999): the note and selection chips do not follow a read-only claimed tab. */
function mount(focus: Partial<FocusDocument> | null) {
  let listener: ((event: { type: string }) => void) | null = null;
  const state = { focus };
  const api = {
    documents: {
      focus: () => state.focus,
      onChange: (handler: (event: { type: string }) => void) => {
        listener = handler;
        return () => undefined;
      },
    },
  } as unknown as DreyPluginApi;
  const parts = { openNote: vi.fn(), closeNote: vi.fn(), followSelection: vi.fn() };
  const things = { follow: vi.fn() };
  followFocus(api, parts as unknown as MessageParts, things);
  const change = (next: Partial<FocusDocument> | null): void => {
    state.focus = next;
    listener?.({ type: 'focus-changed' });
  };
  return { parts, things, change };
}

const TEXT = { kind: 'text', path: 'C:/work/T-1/src/MainWindow.xaml', vaultId: null, selection: { text: '<Grid />', from: 0, to: 8 } } as const;

describe('followFocus', () => {
  it('follows an ordinary text tab with the note chip and its selection', () => {
    const { parts } = mount({ ...TEXT, path: 'notes/a.md', vaultId: 'v1' });
    expect(parts.openNote).toHaveBeenCalledWith('notes/a.md');
    expect(parts.followSelection).toHaveBeenCalledWith('<Grid />', { path: 'notes/a.md', vaultId: 'v1' });
  });

  it('M3 (round 4): a never-saved tab’s selection is marked so; a file outside the vaults is not', () => {
    const { parts, change } = mount({ ...TEXT, path: 'Untitled 1', vaultId: null });
    expect(parts.followSelection).toHaveBeenLastCalledWith('<Grid />', { path: 'Untitled 1', unsaved: true });
    change({ ...TEXT });
    expect(parts.followSelection).toHaveBeenLastCalledWith('<Grid />', { path: 'C:/work/T-1/src/MainWindow.xaml' });
  });

  it('follows a drawing in its editor by the file it shows, but no other tab of a plugin', () => {
    const { parts, things, change } = mount({ kind: 'drawio', path: 'v1::a.drawio.svg', vaultId: null, file: { vaultId: 'v1', path: 'a.drawio.svg' } });
    expect(parts.openNote).toHaveBeenCalledWith('a.drawio.svg');
    expect(parts.followSelection).toHaveBeenLastCalledWith(null, expect.anything());
    change({ kind: 'drawio', path: 'v1::a.drawio.png', vaultId: null, file: { vaultId: 'v1', path: 'a.drawio.png' } });
    change({ kind: 'browser', path: 'browser://1', vaultId: null });
    expect(parts.openNote).toHaveBeenCalledTimes(1);
    expect(parts.closeNote).toHaveBeenCalledTimes(2);
    change({ ...TEXT });
    change({ ...TEXT, path: 'notes/a.md', vaultId: 'v1' });
    expect(things.follow.mock.calls).toEqual([['v1::a.drawio.svg', undefined], ['v1::a.drawio.png', undefined], ['browser://1', undefined], [TEXT.path, undefined], ['notes/a.md', 'v1']]);
  });

  it('leaves a read-only claimed tab out: no note, no selection', () => {
    const { parts, change } = mount({ ...TEXT, readOnly: true });
    expect(parts.openNote).not.toHaveBeenCalled();
    expect(parts.closeNote).toHaveBeenCalledTimes(1);
    expect(parts.followSelection).toHaveBeenCalledWith(null, expect.anything());
    change({ ...TEXT, path: 'notes/a.md', vaultId: 'v1' });
    expect(parts.openNote).toHaveBeenCalledWith('notes/a.md');
    change({ ...TEXT, readOnly: true });
    expect(parts.closeNote).toHaveBeenCalledTimes(2);
  });
});
