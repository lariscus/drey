import { describe, expect, it } from 'vitest';
import type { VaultFileEntry, VaultStatus } from '../ipc-api';
import type { VaultAccess } from './access';
import type { ToolVault, VaultCallOptions, VaultToolDeps } from './types';
import { VaultTools } from './vault-tools';
import { NO_LINKS } from '../no-links.fixture';

/**
 * req-812 — the check of Pia's *Rename note* card (`VaultTools.checkMove`): the same rules as `vault_move` before
 * it asks (scope, the gate of her access on both folders, the app's folders, the read-only paths), plus that the
 * file is there and the target free. It moves nothing.
 */
const FILES: Record<string, string> = {
  'concepts/chestnut.md': '# Moon Garden\n',
  'concepts/other.md': 'x\n',
  'journal/tax.md': 'tax\n',
  'closed/c.md': 'c\n',
  'chats/2026/12/a.md': '---\nkind: chat\n---\n',
};

const RIGHT: VaultAccess = {
  vaults: { notes: { source: 'main', pia: { default: 'open', folders: { 'main/journal': 'none', 'main/closed': 'none' } } } },
};

function harness(second?: { id: string; name: string }): { tools: VaultTools; store: Record<string, string>; renames: string[] } {
  const store = { ...FILES };
  const renames: string[] = [];
  const vault: ToolVault = {
    listVaults: () =>
      [
        { id: 'notes', name: 'Notes', path: '/v/notes', exists: true, active: true } as VaultStatus,
        ...(second === undefined ? [] : [{ ...second, path: '/v/second', exists: true, active: false } as VaultStatus]),
      ],
    getActiveVaultId: () => 'notes',
    listFiles: async () => Object.keys(store).map((p): VaultFileEntry => ({ name: p, relativePath: p, type: 'file' })),
    listMarkdownFiles: async () => Object.keys(store),
    readFile: async (p) => {
      const content = store[p];
      if (content === undefined) {
        throw new Error('missing');
      }
      return { content, modifiedMs: 1 };
    },
    writeFile: async (p, content) => {
      store[p] = content;
      return 2;
    },
    ...NO_LINKS,
    entryExists: async (p) => {
      if (p.startsWith('locked/')) {
        throw new Error('EPERM');
      }
      return p in store;
    },
    deleteEntry: async () => ({ trashed: false }),
  };
  const deps: VaultToolDeps = {
    vault,
    getSearchProvider: () => null,
    getTaskProvider: () => null,
    getConfig: () => ({ mcp: { yolo: false } }),
    confirmWrite: async () => true,
    approve: async () => true,
    rename: async (request) => {
      renames.push(`${request.fromRel} -> ${request.toRel}`);
      return { path: request.toRel, written: [], buffers: [], assets: [], failed: [] };
    },
    announce: () => undefined,
    announceRefresh: () => undefined,
  };
  return { tools: new VaultTools(deps), store, renames };
}

// Pia's options: no writes, the app's folders out, the deny list on, the gate.
const PIA: VaultCallOptions = { write: 'off', protectAppFolders: true, denyList: true, access: RIGHT, scope: [] };

describe('checkMove (req-812)', () => {
  it('answers the move as it would run, by the vault id and name, and moves nothing', async () => {
    const { tools, renames } = harness();
    const checked = await tools.checkMove({ from: 'concepts/chestnut.md', to: 'concepts/moon-garden.md' }, PIA);
    expect(checked).toEqual({ ok: true, vaultId: 'notes', vault: 'Notes', from: 'concepts/chestnut.md', to: 'concepts/moon-garden.md' });
    expect(renames).toEqual([]);
  });

  it('takes a move into another folder the same way, and the vault by its name', async () => {
    const { tools } = harness();
    const checked = await tools.checkMove({ from: 'concepts/chestnut.md', to: 'archive/chestnut.md', vault: 'Notes' }, PIA);
    expect(checked.ok).toBe(true);
  });

  it('refuses a file that is not there, and a target that is taken', async () => {
    const { tools } = harness();
    const missing = await tools.checkMove({ from: 'concepts/nope.md', to: 'concepts/x.md' }, PIA);
    const taken = await tools.checkMove({ from: 'concepts/chestnut.md', to: 'concepts/other.md' }, PIA);
    expect(missing).toEqual({ ok: false, error: expect.stringContaining('there is no file "concepts/nope.md"') });
    expect(taken).toEqual({ ok: false, error: expect.stringContaining('"concepts/other.md" already exists') });
  });

  it('refuses a target nobody could look at: it is not free', async () => {
    const { tools } = harness();
    const checked = await tools.checkMove({ from: 'concepts/chestnut.md', to: 'locked/chestnut.md' }, PIA);
    expect(checked.ok).toBe(false);
  });

  it('takes the vault label off both paths', async () => {
    const { tools, renames } = harness();
    const moved = await tools.call('vault_move', { from: 'notes:concepts/chestnut.md', to: 'notes:concepts/moon.md' }, { write: 'auto' });
    expect(moved.isError).not.toBe(true);
    expect(renames).toEqual(['concepts/chestnut.md -> concepts/moon.md']);
  });

  it('refuses a target labelled with another vault', async () => {
    const { tools, renames } = harness({ id: 'work', name: 'Work' });
    const moved = await tools.call('vault_move', { from: 'notes:concepts/chestnut.md', to: 'work:chestnut.md' }, { write: 'auto' });
    expect(moved.content[0].text).toContain('`to` names "work"');
    expect(renames).toEqual([]);
  });

  it('refuses a file in a folder she may not read, and a target in an excluded folder', async () => {
    const { tools } = harness();
    const asked = await tools.checkMove({ from: 'journal/tax.md', to: 'concepts/tax.md' }, PIA);
    const excluded = await tools.checkMove({ from: 'concepts/chestnut.md', to: 'closed/chestnut.md' }, PIA);
    expect(asked.ok).toBe(false);
    expect(excluded.ok).toBe(false);
  });

  it('keeps the app\'s folders refused, both ways', async () => {
    const { tools } = harness();
    const out = await tools.checkMove({ from: 'chats/2026/12/a.md', to: 'concepts/a.md' }, PIA);
    const into = await tools.checkMove({ from: 'concepts/chestnut.md', to: 'chats/chestnut.md' }, PIA);
    expect(out).toEqual({ ok: false, error: expect.stringContaining('belongs to the app') });
    expect(into).toEqual({ ok: false, error: expect.stringContaining('belongs to the app') });
  });

  it('leaves vault_move as it was: the same rules, then the rename', async () => {
    const { tools, renames } = harness();
    const moved = await tools.call('vault_move', { from: 'concepts/chestnut.md', to: 'concepts/moon-garden.md' }, { write: 'auto' });
    const refused = await tools.call('vault_move', { from: 'concepts/chestnut.md', to: 'closed/x.md' }, { write: 'auto', access: RIGHT, scope: [] });
    expect(moved.isError).not.toBe(true);
    expect(refused.isError).toBe(true);
    expect(renames).toEqual(['concepts/chestnut.md -> concepts/moon-garden.md']);
  });
});
