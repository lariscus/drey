import { describe, expect, it } from 'vitest';
import type { ApplyResult, NoteOp, NoteRef } from '../../shared/note-changes/file-changes';
import { names, NOTES, startOverNotes } from '../../shared/note-changes/notes-in-memory.spec-support';
import { createSearchPart } from './search-part';

const start = () => startOverNotes(createSearchPart(null));
interface Preview {
  readonly ops: readonly NoteOp[];
  readonly unreadable: readonly NoteRef[];
}
const REPLACE = { query: { tags: [], text: 'alpha' }, replacement: 'beta', scope: { kind: 'all' } };

describe('a replace across notes', () => {
  it('leaves out the notes the window changes in their tabs, by vault and path', async () => {
    const { call } = await start();
    const preview = await call<{ ops: NoteOp[] }>('replace-preview', { ...REPLACE, exclude: [{ vaultId: 'v1', path: 'a.md' }] });
    expect(names(preview.ops)).toEqual(['v1:b.md', 'v2:a.md']);
  });

  it('changes the confirmed notes only', async () => {
    const { call, notes } = await start();
    const files = (await call<Preview>('replace-preview', REPLACE)).ops.filter(({ vaultId }) => vaultId === 'v2');
    expect(names((await call<ApplyResult>('replace-apply', { ...REPLACE, files })).applied)).toEqual(['v2:a.md']);
    expect(notes).toEqual({ ...NOTES, 'v2:a.md': '## A #old\nbeta\n' });
  });

  it('names a confirmed note that is gone or holds another text by now, and changes nothing in it', async () => {
    const { call, notes } = await start();
    const files = (await call<Preview>('replace-preview', REPLACE)).ops;
    notes['v1:a.md'] = undefined;
    notes['v1:b.md'] = `${NOTES['v1:b.md']}one more alpha\n`;
    const result = await call<ApplyResult>('replace-apply', { ...REPLACE, files });
    expect(names(result.applied)).toEqual(['v2:a.md']);
    expect(names(result.skipped)).toEqual(['v1:a.md', 'v1:b.md']);
    expect(notes['v1:b.md']).toContain('one more alpha');
  });

  it('names a note that is there and could not be read for the preview, not one that is gone', async () => {
    const { call, notes, vault } = await start();
    notes['v1:a.md'] = undefined;
    const read = vault.read;
    vault.read = (path, opts) => (path === 'b.md' ? Promise.reject(Object.assign(new Error('locked'), { code: 'EBUSY' })) : read(path, opts));
    const preview = await call<Preview>('replace-preview', REPLACE);
    expect(names(preview.ops)).toEqual(['v2:a.md']);
    expect(names(preview.unreadable)).toEqual(['v1:b.md']);
  });

  it('covers notes only, also right after another kind of file was saved', async () => {
    const { call, notes, save, settle } = await start();
    notes['v1:site.css'] = '#old alpha\n';
    save({ vaultId: 'v1', path: 'site.css', content: '#old alpha\n' });
    await settle();
    expect(names((await call<{ ops: NoteOp[] }>('replace-preview', REPLACE)).ops)).toEqual(['v1:a.md', 'v1:b.md', 'v2:a.md']);
  });
});
