import { describe, expect, it } from 'vitest';
import type { VaultFileEntry, VaultStatus } from '../ipc-api';
import type { SectionSearchProvider } from '../plugin-api';
import { vaultAccessOf, type AccessWorkspace } from './access';
import type { ToolVault, VaultCallOptions, VaultToolDeps } from './types';
import { VaultTools } from './vault-tools';
import { NO_LINKS } from '../no-links.fixture';

const status = (id: string, exists = true): VaultStatus => ({ id, name: id.toUpperCase(), path: `/${id}`, exists, active: id === 'notes' }) as VaultStatus;
const failure = (code: string): Error => Object.assign(new Error(`${code}: /secret/place`), { code });

interface World {
  readonly vaults?: readonly VaultStatus[];
  /** Per vault: its notes and folders that could not be read; an error when it cannot be listed. */
  readonly listings?: Record<string, { paths: string[]; unread: string[] } | Error>;
  readonly texts?: Record<string, string | Error>;
  readonly tree?: VaultFileEntry[];
  readonly sections?: SectionSearchProvider;
  readonly unsaved?: { vaultId: string; path: string; content: string }[];
}

function tools({ vaults = [status('notes')], listings = {}, texts = {}, tree = [], sections, unsaved = [] }: World): VaultTools {
  const vault: ToolVault = {
    listVaults: () => [...vaults],
    getActiveVaultId: () => 'notes',
    listFiles: async () => tree,
    listMarkdownFiles: async () => {
      throw new Error('a search asks for the searchable notes');
    },
    searchableNotes: async (id) => {
      const listing = listings[id!] ?? { paths: [], unread: [] };
      if (listing instanceof Error) {
        throw listing;
      }
      return listing;
    },
    readFile: async (path) => {
      const text = texts[path] ?? 'nothing here';
      if (text instanceof Error) {
        throw text;
      }
      return { content: text, modifiedMs: 1 };
    },
    writeFile: async () => 1,
    ...NO_LINKS,
    deleteEntry: async () => ({ trashed: false }),
  };
  return new VaultTools({ vault, openDocs: { dirty: async () => unsaved, peek: async () => null }, getSearchProvider: () => sections ?? null, getTaskProvider: () => null, getConfig: () => ({ mcp: { yolo: false } }) } as unknown as VaultToolDeps);
}

async function ask(world: World, args: Record<string, unknown> = {}, options?: VaultCallOptions): Promise<{ text: string; isError: boolean }> {
  const result = await tools(world).call('vault_search', { query: 'fox', ...args }, options);
  return { text: result.content[0]!.text, isError: result.isError === true };
}

describe('what a word search says it could not search', () => {
  it('counts notes that could not be read, not those deleted meanwhile, and names none', async () => {
    const { text } = await ask({
      listings: { notes: { paths: ['a.md', 'locked.md', 'gone.md'], unread: ['shut'] } },
      texts: { 'a.md': 'a fox', 'locked.md': failure('EBUSY'), 'gone.md': failure('ENOENT') },
    });
    expect(text).toContain('1: a fox');
    expect(text).toContain('[vault "NOTES": 2 folders or notes could not be read');
    expect(text).not.toMatch(/locked|shut|secret|gone/);
  });

  it.each(['EISDIR', 'ENOTDIR'])('counts no failure when `path` is no file (%s)', async (code) => {
    const { text } = await ask({ texts: { 'v1.2': failure(code) } }, { path: 'v1.2' });
    expect(text).toContain('No notes to search');
    expect(text).not.toContain('could not be read');
  });

  it('searches the unsaved text of a note only when it searches the note: not one git ignores', async () => {
    const unsaved = ['a.md', 'out/copy.md'].map((path) => ({ vaultId: 'notes', path, content: `fox in ${path}` }));
    const { text } = await ask({ listings: { notes: { paths: ['a.md'], unread: [] } }, unsaved });
    expect(text).toContain('fox in a.md');
    expect(text).not.toContain('copy.md');
  });

  it('says that very long notes were cut', async () => {
    const { text } = await ask({ listings: { notes: { paths: ['long.md'], unread: [] } }, texts: { 'long.md': `${'x\n'.repeat(300_000)}fox` } });
    expect(text).toContain('No matches');
    expect(text).toContain('[1 very long note searched only up to character 524,288]');
  });

  it('says how many files it left out also when nothing was found', async () => {
    const { text } = await ask({ listings: { notes: { paths: Array.from({ length: 2003 }, (_, at) => `n${at}.md`), unread: [] } } });
    expect(text).toContain('No matches');
    expect(text).toContain('[3 files not searched');
  });

  it('searches the other vaults when one cannot be read', async () => {
    const { text, isError } = await ask({
      vaults: [status('notes'), status('work')],
      listings: { notes: failure('EPERM'), work: { paths: ['a.md'], unread: [] } },
      texts: { 'a.md': 'a fox' },
    });
    expect(isError).toBe(false);
    expect(text).toContain('a fox');
    expect(text).toContain('[vault "NOTES" could not be read: its notes are missing from this answer]');
  });

  it('is an error without a disk path when no vault can be read', async () => {
    const { text, isError } = await ask({ listings: { notes: failure('EPERM') } });
    expect(isError).toBe(true);
    expect(text).toContain('NOTES');
    expect(text).not.toContain('secret');
  });

  it('names a vault whose folder is not there, unless another was asked for', async () => {
    const world: World = { vaults: [status('notes'), status('away', false)], listings: { notes: { paths: ['a.md'], unread: [] } }, texts: { 'a.md': 'a fox' } };
    expect((await ask(world)).text).toContain('[vault "AWAY" is not there at the moment');
    expect((await ask(world, { vault: 'notes' })).text).not.toContain('AWAY');
  });
});

describe('what is closed to the caller', () => {
  const WORKSPACE: AccessWorkspace = {
    active: true,
    pia: { default: 'open', folders: { 'main/Clients': 'local' } },
    sources: [{ name: 'Notes', kind: 'main', vaultId: 'notes' }],
  };
  const options: VaultCallOptions = { denyList: true, access: vaultAccessOf([WORKSPACE], false) };

  it('is neither named nor counted among what could not be read', async () => {
    const { text } = await ask({ listings: { notes: { paths: ['a.md'], unread: ['Clients', 'Clients/Acme'] } } }, {}, options);
    expect(text).toContain('No matches');
    expect(text).not.toContain('could not be read');
    expect(text).not.toContain('Clients');
  });

  it('keeps a vault that is gone and no right of the caller names out of the answer', async () => {
    const { text } = await ask({ vaults: [status('notes'), status('hidden', false)], listings: { notes: { paths: ['a.md'], unread: [] } } }, {}, { ...options, scope: [] });
    expect(text).not.toContain('HIDDEN');
  });

  it('is not told apart by an error of the read that is no disk failure', async () => {
    const { text } = await ask({ listings: { notes: { paths: ['a.md'], unread: [] } }, texts: { 'a.md': new Error('refused: a link') } });
    expect(text).not.toContain('could not be read');
  });
});

describe('the other tools', () => {
  it('a tag search tells of folders its index misses', async () => {
    const sections = { search: async () => [], whenIndexed: async () => [], unread: async () => [{ vaultId: 'notes', path: 'shut' }] } as unknown as SectionSearchProvider;
    const { text } = await ask({ sections }, { tags: ['t'], query: '' });
    expect(text).toContain('[vault "NOTES": 1 folder or note could not be read');
    expect(text).not.toContain('shut');
  });

  it('vault_list tells that a folder could not be read', async () => {
    const tree: VaultFileEntry[] = [{ name: 'a.md', relativePath: 'a.md', type: 'file' }, { name: 'shut', relativePath: 'shut', type: 'directory', children: [], unreadable: true }];
    const result = await tools({ tree }).call('vault_list', {});
    expect(result.content[0]!.text).toContain('[vault "NOTES": 1 folder or note could not be read');
  });
});
