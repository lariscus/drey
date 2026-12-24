import { describe, expect, it } from 'vitest';
import { PanelClipEntry, clipAfterDelete, clipAfterRelocate, withoutNested } from './panel-clipboard';

const e = (vaultId: string, path: string): PanelClipEntry => ({ vaultId, path, name: path.slice(path.lastIndexOf('/') + 1) });

describe('panel clipboard (req-765)', () => {
  it('drops the entries at or under a deleted path, only in its vault', () => {
    const clip = [e('va', 'notes'), e('va', 'notes/a.md'), e('va', 'notes2/b.md'), e('vb', 'notes/a.md')];
    expect(clipAfterDelete(clip, 'va', 'notes')).toEqual([e('va', 'notes2/b.md'), e('vb', 'notes/a.md')]);
    expect(clipAfterDelete(clip, 'va', 'other')).toBe(clip);
  });

  it('lets entries at or under a relocated path follow it, across vaults too', () => {
    const clip = [e('va', 'notes'), e('va', 'notes/sub/a.md'), e('va', 'x.md')];
    expect(clipAfterRelocate(clip, { vaultId: 'va', path: 'notes' }, { vaultId: 'vb', path: 'archive/notes' })).toEqual([
      e('vb', 'archive/notes'),
      e('vb', 'archive/notes/sub/a.md'),
      e('va', 'x.md'),
    ]);
    expect(clipAfterRelocate(clip, { vaultId: 'va', path: 'y.md' }, { vaultId: 'va', path: 'z.md' })).toBe(clip);
  });

  it('marks a folder once, not again for the entries inside it', () => {
    expect(withoutNested([e('va', 'notes'), e('va', 'notes/a.md'), e('vb', 'notes/a.md'), e('va', 'notes2')])).toEqual([
      e('va', 'notes'),
      e('vb', 'notes/a.md'),
      e('va', 'notes2'),
    ]);
  });
});
