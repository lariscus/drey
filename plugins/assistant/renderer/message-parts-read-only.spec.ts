import { describe, expect, it, vi } from 'vitest';
import { SkillChips } from './skill-chips';
import { MessageParts, type NoteDoc } from './message-parts';

/** SDK 1.179 (req-999, re-review A): a read-only claimed tab is never a message's note, whoever asks. */
describe('MessageParts.openNote', () => {
  it('keeps a read-only file out of the note and takes an ordinary one', () => {
    const docs: Record<string, ReturnType<NoteDoc>> = {
      'C:/work/T-1/src/MainWindow.xaml': { path: 'C:/work/T-1/src/MainWindow.xaml', body: '<Window />', vaultId: null, readOnly: true },
      'notes/a.md': { path: 'notes/a.md', body: 'A', vaultId: 'v1' },
    };
    const changed = vi.fn();
    const parts = new MessageParts((path) => docs[path] ?? null, changed, new SkillChips(() => ({ id: null }), changed));
    parts.openNote('notes/a.md');
    expect(parts.notePath()).toBe('notes/a.md');
    parts.openNote('C:/work/T-1/src/MainWindow.xaml');
    expect(parts.notePath()).toBeNull();
  });
});
