import { describe, expect, it } from 'vitest';
import { LinkedFileRefusal } from '../../packages/workspace/src/deny/linked-file';
import type { VaultStatus } from '../ipc-api';
import type { VaultToolDeps } from './types';
import { VaultTools } from './vault-tools';

/** A file with a second name on disk is not read for a model, and neither is the text its open tab holds. */
function tools(): VaultTools {
  const buffers: Record<string, string> = { 'twice.md': 'needle in the linked tab', 'once.md': 'needle in the open tab', 'gone.md': 'needle in a tab without a file' };
  const deps = {
    vault: {
      listVaults: () => [{ id: 'notes', name: 'notes', path: '/v', exists: true, active: true } as VaultStatus],
      getActiveVaultId: () => 'notes',
      listFiles: async () => [],
      listMarkdownFiles: async () => ['twice.md', 'once.md'],
      readFile: async (path: string) => (path === 'twice.md' ? Promise.reject(new LinkedFileRefusal()) : path === 'once.md' ? { content: 'on disk', modifiedMs: 1 } : Promise.reject(new Error('gone'))),
      writeFile: async () => 2,
      deleteEntry: async () => ({ trashed: false }),
    },
    getSearchProvider: () => null,
    getTaskProvider: () => null,
    getConfig: () => ({ mcp: { yolo: false } }),
    openDocs: {
      peek: async (_vault: string, path: string) => ({ content: buffers[path]!, dirty: true }),
      dirty: async () => Object.entries(buffers).map(([path, content]) => ({ vaultId: 'notes', path, content })),
    },
  } as unknown as VaultToolDeps;
  return new VaultTools(deps);
}

const call = async (name: string, args: Record<string, unknown>): Promise<string> => (await tools().call(name, args)).content.map((block) => block.text).join('\n');

describe('the open text of a file with a second name on disk', () => {
  it('is not read; an ordinary open note and one gone on disk are', async () => {
    expect(await call('vault_read', { path: 'twice.md' })).toMatch(/^Error: .*more than one name on disk/);
    expect(await call('vault_read', { path: 'once.md' })).toContain('needle in the open tab');
    expect(await call('vault_read', { path: 'gone.md' })).toContain('needle in a tab without a file');
  });

  it('is not found by a search', async () => {
    const found = await call('vault_search', { query: 'needle' });
    expect(found).toContain('once.md');
    expect(found).not.toContain('linked tab');
  });
});
