import { describe, expect, it } from 'vitest';
import type { MainPluginContext, NoteListingGaps } from '../../../shared/plugin-api';
import type { ApplyResult, NoteOp } from '../shared/file-changes';
import plugin from './index';

const NOTES: Record<string, string> = {
  'v1:a.md': '## A #old\nalpha\n',
  'v1:b.md': '## B #old\nalpha\n',
  'v2:a.md': '## A #old\nalpha\n',
};

/** The plugin's main half over notes in memory; `call` is the window's side of its channel. */
async function start() {
  const notes: Record<string, string | undefined> = { ...NOTES };
  const handlers = new Map<string, (payload: unknown) => unknown>();
  let saved: (event: { vaultId: string; path: string; content: string }) => void = () => undefined;
  const at = (path: string, opts?: { vaultId?: string }): string => `${opts?.vaultId}:${path}`;
  const vault = {
    onChanged: () => undefined,
    listVaults: async () => [{ id: 'v1', name: 'One', active: true }, { id: 'v2', name: 'Two', active: false }],
    listMarkdownFiles: async ({ vaultId }: { vaultId: string; gaps?: (gaps: NoteListingGaps) => void }) =>
      Object.keys(notes).filter((key) => key.startsWith(`${vaultId}:`)).map((key) => key.slice(vaultId.length + 1)),
    read: async (path: string, opts?: { vaultId?: string }) => {
      const text = notes[at(path, opts)];
      if (text === undefined) {
        throw new Error('no such file');
      }
      return text;
    },
    openTab: async () => null,
    rewrite: async (path: string, change: (text: string) => string | null, opts?: { vaultId?: string }) => {
      const text = notes[at(path, opts)];
      if (text === undefined) {
        throw new Error('no such file');
      }
      const content = change(text);
      if (content === null) {
        return { kind: 'unchanged' };
      }
      notes[at(path, opts)] = content;
      return { kind: 'written', content };
    },
  };
  const ctx = {
    appConfig: { get: () => ({ templates: { dir: 'templates', promptsDir: 'prompts' } }) },
    config: { get: async () => undefined },
    save: { onNoteSaved: (hook: typeof saved) => (saved = hook) },
    search: { registerSectionSearch: () => undefined, notifyChanged: () => undefined },
    ipc: { handle: (method: string, handler: (payload: unknown) => unknown) => handlers.set(method, handler) },
    log: () => undefined,
    vault,
  } as unknown as MainPluginContext;
  await plugin.activate(ctx);
  for (const [key, content] of Object.entries(notes)) {
    saved({ vaultId: key.slice(0, 2), path: key.slice(3), content: content! });
  }
  // The index takes a vault's saves in order, a few turns after the hook returns.
  const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
  await settle();
  const call = async <T>(method: string, payload: unknown): Promise<T> => (await handlers.get(method)!(payload)) as T;
  return { notes, call, save: saved, settle, vault };
}

const names = (ops: readonly { vaultId: string; path: string }[]): string[] => ops.map((op) => `${op.vaultId}:${op.path}`).sort();
const REPLACE = { query: { tags: [], text: 'alpha' }, replacement: 'beta', scope: { kind: 'all' } };
const RENAME = { from: 'old', to: 'new', includeDescendants: true };

describe('a change across notes', () => {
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
    const exclude = [{ vaultId: 'v1', path: 'a.md' }];
    const replace = await call<{ ops: NoteOp[] }>('replace-preview', { ...REPLACE, exclude });
    expect(names(replace.ops)).toEqual(['v1:b.md', 'v2:a.md']);
    const rename = await call<{ ops: NoteOp[] }>('rename-preview', { ...RENAME, exclude });
    expect(names(rename.ops)).toEqual(['v1:b.md', 'v2:a.md']);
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
    expect(names((await call<ApplyResult>('replace-apply', { ...REPLACE, files })).applied)).toEqual(['v2:a.md']);
    expect(names((await call<ApplyResult>('rename-apply', { ...RENAME, files })).applied)).toEqual(['v2:a.md']);
    expect(notes).toEqual({ ...NOTES, 'v2:a.md': '## A #new\nbeta\n' });
  });

  it('names a confirmed note that is gone or no longer matches', async () => {
    const files = [{ vaultId: 'v1', path: 'a.md' }, { vaultId: 'v1', path: 'b.md' }, { vaultId: 'v2', path: 'a.md' }];
    for (const [method, request] of [['replace-apply', REPLACE], ['rename-apply', RENAME]] as const) {
      const { call, notes } = await start();
      notes['v1:a.md'] = undefined;
      notes['v1:b.md'] = 'rewritten\n';
      const result = await call<ApplyResult>(method, { ...request, files });
      expect(names(result.applied)).toEqual(['v2:a.md']);
      expect(names(result.skipped)).toEqual(['v1:a.md', 'v1:b.md']);
    }
  });

  it('covers notes only, also right after another kind of file was saved', async () => {
    const { call, notes, save, settle } = await start();
    notes['v1:site.css'] = '#old alpha\n';
    save({ vaultId: 'v1', path: 'site.css', content: '#old alpha\n' });
    await settle();
    expect(names((await call<{ ops: NoteOp[] }>('replace-preview', REPLACE)).ops)).toEqual(['v1:a.md', 'v1:b.md', 'v2:a.md']);
  });

  it('renames in no vault when none is chosen', async () => {
    const { call } = await start();
    await expect(call('rename-preview', { ...RENAME, vaults: [] })).resolves.toMatchObject({ ok: false });
  });
});
