import { describe, expect, it } from 'vitest';
import type { VaultFileEntry, VaultStatus } from '../ipc-api';
import { vaultAccessOf, type AccessWorkspace } from './access';
import { NAMESAKES_MAX } from './namesakes';
import type { VaultCallOptions, VaultToolDeps } from './types';
import { VaultTools } from './vault-tools';

/** An append to a bare name that is not there, while files of that name lie in folders. */
const WORKSPACE: AccessWorkspace = {
  active: true,
  pia: { default: 'open', folders: { 'main/private': 'local', 'main/closed': 'none' } },
  sources: [{ name: 'Home', kind: 'main', vaultId: 'v1' }, { name: 'Project', kind: 'folder', vaultId: 'v2' }],
};
const reader = (readsPrivate: boolean, scope: readonly string[] = ['v1']): VaultCallOptions => ({ access: vaultAccessOf([WORKSPACE], readsPrivate)!, scope, write: 'auto', protectAppFolders: true });
/** A program on the MCP server: no scope, no note, *Private* and *Deny* closed. */
const PROGRAM: VaultCallOptions = { access: vaultAccessOf([{ ...WORKSPACE, sources: [WORKSPACE.sources[0]!] }], false)!, denyList: true, write: 'auto' };

function harness(files: Record<string, readonly string[]>, real: (path: string) => string = (path) => path) {
  const store = new Map(Object.entries(files).flatMap(([id, paths]) => paths.map((path) => [`${id}:${path}`, 'First.\n'] as [string, string])));
  const vaults = Object.keys(files).map((id, at) => ({ id, name: id === 'v1' ? 'Home' : 'Project', path: id, exists: true, active: at === 0 }) as VaultStatus);
  const deps = {
    vault: {
      listVaults: () => vaults,
      getActiveVaultId: () => 'v1',
      listFiles: async (id = 'v1') => [...store.keys()].filter((key) => key.startsWith(`${id}:`)).map((key): VaultFileEntry => ({ name: key.split('/').pop()!, relativePath: key.slice(id.length + 1), type: 'file' })),
      listMarkdownFiles: async () => [],
      readFile: async (path: string, id = 'v1') => {
        const content = store.get(`${id}:${path}`);
        return content === undefined ? Promise.reject(Object.assign(new Error('ENOENT'), { code: 'ENOENT' })) : { content, modifiedMs: 1 };
      },
      writeFile: async (path: string, content: string, id = 'v1') => (store.set(`${id}:${path}`, content), 1),
      realPath: async (path: string) => real(path),
      entryExists: async (path: string, id: string) => [...store.keys()].some((key) => key === `${id}:${path}` || key.startsWith(`${id}:${path}/`)),
    },
    getSearchProvider: () => null,
    getTaskProvider: () => null,
    getConfig: () => ({ mcp: { yolo: true } }),
    confirmWrite: async () => true,
    approve: async () => true,
    announce: () => undefined,
  } as unknown as VaultToolDeps;
  const tools = new VaultTools(deps);
  const append = async (path: string, options: VaultCallOptions) => {
    const result = await tools.call('vault_write', { path, content: 'Vegetarian.\n', mode: 'append' }, options);
    return { ...result, text: result.content[0]!.text };
  };
  return { store, append, tools };
}

describe('an append to a name without its folder', () => {
  it('makes no second file, and names the ones of that name in every folder and vault', async () => {
    const { store, append } = harness({ v1: ['trips/summer/2030.md', 'trips/summer/overview.md', 'trips/Overview.md', 'trips/my-overview.md'], v2: ['docs/overview.md'] });
    const before = new Map(store);
    const result = await append('overview.md', reader(false, ['v1', 'v2']));
    expect(result.isError).toBe(true);
    expect(result.text).toBe(
      'Error: there is no file "overview.md" at the top of Home, so nothing was written. Files of that name: v1:trips/summer/overview.md, v1:trips/Overview.md, v2:docs/overview.md. Pass the full path of the one you mean; a new file at the top is made with mode "create".',
    );
    expect((await append('overview', reader(false, ['v1', 'v2']))).text).toContain('Files of that name: v1:trips/summer/overview.md, v1:trips/Overview.md, v2:docs/overview.md. Pass');
    expect(store).toEqual(before);
  });

  it('runs where the file is there, where the folder is named, and where nothing else has the name', async () => {
    const { store, append } = harness({ v1: ['log.md', 'old/log.md'] });
    for (const path of ['log.md', 'new/log.md', 'fresh.md']) {
      expect((await append(path, reader(false))).isError).toBeUndefined();
    }
    expect([store.get('v1:log.md'), store.get('v1:new/log.md'), store.get('v1:fresh.md')]).toEqual(['First.\nVegetarian.\n', 'Vegetarian.\n', 'Vegetarian.\n']);
  });

  it('says nothing of a file the caller may not know of: the same answer as without it', async () => {
    const closed = ['private/overview.md', 'closed/overview.md', '.drafts/overview.md', 'open/link/overview.md'];
    const real = (path: string): string => path.replace('open/link', 'private');
    for (const options of [reader(false), PROGRAM]) {
      // `.drafts/` is closed to the Assistant's tools; a program is told of it as `vault_list` does.
      const held = options === PROGRAM ? closed.filter((path) => !path.startsWith('.')) : closed;
      const alone = await harness({ v1: ['a.md'] }).append('overview.md', options);
      expect(await harness({ v1: ['a.md', ...held] }, real).append('overview.md', options)).toEqual(alone);
      expect(alone.isError).toBeUndefined();
      const open = await harness({ v1: ['a.md', ...held, 'trips/overview.md'] }, real).append('overview.md', options);
      expect(open.text).toContain('Files of that name: trips/overview.md. Pass');
    }
  });

  it('marks the conversation when it names a private file, as a listing does', async () => {
    const h = harness({ v1: ['private/overview.md'] });
    expect(await h.append('overview.md', reader(true))).toMatchObject({ isError: true, private: true, text: expect.stringContaining('private/overview.md') });
  });

  it('names a few of many', async () => {
    const { append } = harness({ v1: Array.from({ length: NAMESAKES_MAX + 5 }, (_, at) => `f${at}/overview.md`) });
    const { text } = await append('overview.md', reader(false));
    expect(text.split('/overview.md')).toHaveLength(NAMESAKES_MAX + 1);
    expect(text).toContain('(+5 more)');
  });

  it('is found by the model with one listing, which its description says', async () => {
    const { tools } = harness({ v1: ['trips/summer/overview.md', 'Overview.md', 'a.md'] });
    const listed = await tools.call('vault_list', { glob: 'overview.md' }, reader(false));
    expect(listed.content[0]!.text).toContain('trips/summer/overview.md\nOverview.md');
    expect(JSON.stringify(tools.list(reader(false)).find(({ name }) => name === 'vault_list'))).toContain('matches in every folder');
  });
});
