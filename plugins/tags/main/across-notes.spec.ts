import { describe, expect, it } from 'vitest';
import type { ApplyResult, NoteOp } from '../../../shared/note-changes/file-changes';
import { names, NOTES, startOverNotes } from '../../../shared/note-changes/notes-in-memory.spec-support';
import type { SectionSearchProvider } from '../../../shared/plugin-api';
import plugin from './index';

const start = () => startOverNotes(plugin);
const RENAME = { from: 'old', to: 'new', includeDescendants: true };

describe('a rename across notes', () => {
  it('names the vault, the folder and the note a rename could not read', async () => {
    const { call, vault } = await start();
    const { listMarkdownFiles, read } = vault;
    vault.listMarkdownFiles = async (options) => {
      if (options.vaultId === 'v2') {
        throw new Error('EPERM');
      }
      options.gaps?.({ unread: ['shut', 'templates/shut'], ignoresSome: false, isIgnored: () => false });
      return listMarkdownFiles(options);
    };
    vault.read = async (path, options) => {
      if (path === 'b.md') {
        throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
      }
      return read(path, options);
    };
    const preview = await call<{ ops: NoteOp[]; unread: string[] }>('rename-preview', RENAME);
    expect(names(preview.ops)).toEqual(['v1:a.md']);
    expect(preview.unread).toEqual(['One/shut', 'One/b.md', 'Two']);
  });

  it('leaves out the notes the window changes in their tabs, by vault and path', async () => {
    const { call } = await start();
    const preview = await call<{ ops: NoteOp[] }>('rename-preview', { ...RENAME, exclude: [{ vaultId: 'v1', path: 'a.md' }] });
    expect(names(preview.ops)).toEqual(['v1:b.md', 'v2:a.md']);
  });

  it('says which of the open notes git ignores, so their tabs are left alone like their files', async () => {
    const { call, vault } = await start();
    const { listMarkdownFiles } = vault;
    vault.listMarkdownFiles = async (options) => {
      options.gaps?.({ unread: [], ignoresSome: true, isIgnored: (path) => path.startsWith('out/') });
      return listMarkdownFiles(options);
    };
    const exclude = [{ vaultId: 'v1', path: 'out/a.md' }, { vaultId: 'v1', path: 'a.md' }];
    expect(await call('rename-preview', { ...RENAME, vaults: ['v1'], exclude })).toMatchObject({ ignored: [exclude[0]] });
  });

  it('changes the confirmed notes only', async () => {
    const { call, notes } = await start();
    const files = [{ vaultId: 'v2', path: 'a.md' }];
    expect(names((await call<ApplyResult>('rename-apply', { ...RENAME, files })).applied)).toEqual(['v2:a.md']);
    expect(notes).toEqual({ ...NOTES, 'v2:a.md': '## A #new\nalpha\n' });
  });

  it('names a confirmed note that is gone or no longer matches', async () => {
    const files = [{ vaultId: 'v1', path: 'a.md' }, { vaultId: 'v1', path: 'b.md' }, { vaultId: 'v2', path: 'a.md' }];
    const { call, notes } = await start();
    notes['v1:a.md'] = undefined;
    notes['v1:b.md'] = 'rewritten\n';
    const result = await call<ApplyResult>('rename-apply', { ...RENAME, files });
    expect(names(result.applied)).toEqual(['v2:a.md']);
    expect(names(result.skipped)).toEqual(['v1:a.md', 'v1:b.md']);
  });

  it('renames in no vault when none is chosen', async () => {
    const { call } = await start();
    await expect(call('rename-preview', { ...RENAME, vaults: [] })).resolves.toMatchObject({ ok: false });
  });
});

describe('the tag list of Settings', () => {
  it('waits for the index, so a rename covers every folder, and names what it could not read', async () => {
    let finish: (failed: string[]) => void = () => undefined;
    const index = {
      whenIndexed: () => new Promise<string[]>((resolve) => (finish = resolve)),
      unread: async () => [{ vaultId: 'v1', path: 'shut' }],
      vocabularyOf: (vaultId: string) => (vaultId === 'v1' ? [{ tag: 'home', count: 1 }] : []),
    } as unknown as SectionSearchProvider;
    const { call, settle } = await startOverNotes(plugin, index);
    let reply: unknown;
    void call('tag-list', {}).then((value) => (reply = value));
    await settle();
    expect(reply).toBeUndefined();
    finish(['v2']);
    await settle();
    expect(reply).toMatchObject({ tags: { v1: [{ tag: 'home', count: 1 }], v2: [] }, unread: ['One/shut', 'Two'] });
  });
});
