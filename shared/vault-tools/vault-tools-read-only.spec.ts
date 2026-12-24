import { describe, expect, it } from 'vitest';
import type { VaultFileEntry, VaultStatus } from '../ipc-api';
import type { ToolVault, VaultCallOptions, VaultToolDeps } from './types';
import { VaultTools } from './vault-tools';
import { NO_LINKS } from '../no-links.fixture';

/**
 * req-581: the paths a call's tools may read and never change — the companion's
 * `memory.md`, which a note turn leaves to the memory card the owner keeps. Drey's plugin host
 * hands them to every assistant call while a companion is offered; a call without them (a program
 * on the MCP server, a worker) is unchanged.
 */
const MEMORY = 'tickets/_meta/personas/pia/memory.md';

function harness(): { tools: VaultTools; store: Record<string, Record<string, string>> } {
  const store: Record<string, Record<string, string>> = { notes: { 'a.md': 'alpha\n', [MEMORY]: '# Memory\n' } };
  const vault: ToolVault = {
    listVaults: () => Object.keys(store).map((id) => ({ id, name: id, path: `/v/${id}`, exists: true, active: true }) as VaultStatus),
    getActiveVaultId: () => 'notes',
    listFiles: async (id) => Object.keys(store[id ?? 'notes'] ?? {}).map((p): VaultFileEntry => ({ name: p, relativePath: p, type: 'file' })),
    listMarkdownFiles: async (id) => Object.keys(store[id ?? 'notes'] ?? {}),
    readFile: async (p, id) => {
      const content = store[id ?? 'notes']?.[p];
      if (content === undefined) {
        throw new Error('missing');
      }
      return { content, modifiedMs: 1 };
    },
    writeFile: async (p, content, id) => {
      store[id ?? 'notes']![p] = content;
      return 2;
    },
    ...NO_LINKS,
    deleteEntry: async () => ({ trashed: false }),
  };
  const deps: VaultToolDeps = {
    vault,
    getSearchProvider: () => null,
    getTaskProvider: () => null,
    getConfig: () => ({ mcp: { yolo: false } } as never),
    confirmWrite: async () => true,
    approve: async () => true,
    rename: async (request) => ({ path: request.toRel, written: [], buffers: [], assets: [], failed: [] }),
    announce: () => undefined,
    announceRefresh: () => undefined,
  };
  return { tools: new VaultTools(deps), store };
}

const ASSISTANT: VaultCallOptions = { write: 'auto', readOnlyPaths: [MEMORY] };
const PLAIN: VaultCallOptions = { write: 'auto' };

const textOf = (result: { content: { text: string }[] }): string => result.content.map((c) => c.text).join('\n');

describe('read-only paths (req-581): a note turn cannot write the memory file', () => {
  it('refuses an edit, an overwrite, an append, a move and a deletion of the file, and writes nothing', async () => {
    const { tools, store } = harness();

    const edit = await tools.call('vault_edit', { path: MEMORY, edits: [{ old_text: '# Memory', new_text: '# M' }] }, ASSISTANT);
    const overwrite = await tools.call('vault_write', { path: MEMORY, content: 'x', mode: 'overwrite' }, ASSISTANT);
    const append = await tools.call('vault_write', { path: MEMORY, content: 'x', mode: 'append' }, ASSISTANT);
    const move = await tools.call('vault_move', { from: MEMORY, to: 'notes/memory-copy.md' }, ASSISTANT);
    const onto = await tools.call('vault_move', { from: 'a.md', to: MEMORY }, ASSISTANT);
    const remove = await tools.call('vault_delete', { path: MEMORY }, ASSISTANT);

    for (const result of [edit, overwrite, append, move, onto, remove]) {
      expect(result.isError).toBe(true);
      expect(textOf(result)).toMatch(new RegExp(`^Error: ${MEMORY.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')} cannot be changed, moved or deleted with a tool`));
    }
    expect(store['notes']![MEMORY]).toBe('# Memory\n');
    expect(store['notes']!['a.md']).toBe('alpha\n');
    expect(Object.keys(store['notes']!)).toEqual(['a.md', MEMORY]);
  });

  it('reads the file and lists it — it is knowledge, only the change is refused', async () => {
    const { tools } = harness();

    expect(textOf(await tools.call('vault_read', { path: MEMORY }, ASSISTANT))).toContain('1: # Memory');
    const list = await tools.call('vault_list', {}, ASSISTANT);
    expect(textOf(list)).toContain('memory.md');
  });

  it('leaves every other file changeable, and changes nothing for a call without the paths', async () => {
    const { tools, store } = harness();

    expect((await tools.call('vault_edit', { path: 'a.md', edits: [{ old_text: 'alpha', new_text: 'ALPHA' }] }, ASSISTANT)).isError).not.toBe(true);
    expect((await tools.call('vault_edit', { path: MEMORY, edits: [{ old_text: '# Memory', new_text: '# M' }] }, PLAIN)).isError).not.toBe(true);

    expect(store['notes']!['a.md']).toBe('ALPHA\n');
    expect(store['notes']![MEMORY]).toBe('# M\n');
  });
});
