import { describe, expect, it, vi } from 'vitest';

const handlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => unknown>());
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, handler: (...args: unknown[]) => unknown) => void handlers.set(channel, handler), on: () => undefined },
  shell: {},
  dialog: {},
  app: { getPath: () => '' },
  BrowserWindow: { getAllWindows: () => [] },
}));

import { IPC_CHANNELS } from '../../shared/ipc-api';
import { LinkRewriter } from '../../shared/link-rewrite/rewriter';
import { registerVaultHandlers } from './vault-handlers';

describe('a new note', () => {
  it('is announced to the indexes before its first save; another file is not', async () => {
    const events: unknown[] = [];
    const deps = {
      vaultManager: { resolveVaultId: (id?: string) => id ?? 'active', createFile: async (path: string) => path },
      pluginHost: { emitVaultChange: (event: unknown) => events.push(event) },
    };
    registerVaultHandlers(deps as unknown as Parameters<typeof registerVaultHandlers>[0]);
    const create = handlers.get(IPC_CHANNELS.vaultCreateFile)!;
    expect(await create({}, 'New.md')).toBe('New.md');
    await create({}, 'board.excalidraw', 'v2');
    expect(events).toEqual([{ kind: 'write', path: 'New.md', vaultId: 'active' }]);
  });
});

describe('a deletion', () => {
  it('names each deleted path before the round over its vault', async () => {
    const events: unknown[] = [];
    const deps = {
      vaultManager: { resolveVaultId: (id?: string) => id ?? 'active', deleteEntry: async () => ({ trashed: true }) },
      pluginHost: { emitVaultChange: (event: unknown) => events.push(event) },
    };
    registerVaultHandlers(deps as unknown as Parameters<typeof registerVaultHandlers>[0]);
    expect(await handlers.get(IPC_CHANNELS.vaultDeleteMany)!({}, ['chats/a.md', 'old'])).toEqual([]);
    expect(events).toEqual([
      { kind: 'delete', path: 'chats/a.md', vaultId: 'active' },
      { kind: 'delete', path: 'old', vaultId: 'active' },
      { kind: 'refresh', vaultId: 'active' },
    ]);
  });

  it('that fails half-way still names what went', async () => {
    const events: unknown[] = [];
    const deps = {
      vaultManager: { resolveVaultId: () => 'v1', deleteEntry: async (path: string) => (path === 'held.md' ? Promise.reject(new Error('EBUSY')) : { trashed: true }) },
      pluginHost: { emitVaultChange: (event: unknown) => events.push(event) },
    };
    registerVaultHandlers(deps as unknown as Parameters<typeof registerVaultHandlers>[0]);
    await expect(handlers.get(IPC_CHANNELS.vaultDeleteMany)!({}, ['a.md', 'held.md'])).rejects.toThrow('EBUSY');
    expect(events).toContainEqual({ kind: 'delete', path: 'a.md', vaultId: 'v1' });
  });
});

describe('a rename', () => {
  const setup = (): { events: unknown[]; full: ReturnType<typeof vi.fn> } => {
    const events: unknown[] = [];
    const full = vi.fn();
    const deps = {
      vaultManager: {
        resolveVaultId: (id?: string) => id ?? 'active',
        renameEntry: async (_from: string, to: string) => to,
        listMarkdownFiles: async () => [],
        listVaultFiles: async () => [],
        listVaults: () => [],
      },
      pluginHost: { emitVaultChange: (event: unknown) => events.push(event) },
      fullVaultRefresh: full,
    };
    registerVaultHandlers(deps as unknown as Parameters<typeof registerVaultHandlers>[0]);
    return { events, full };
  };

  it('names the former path', async () => {
    const { events } = setup();
    await handlers.get(IPC_CHANNELS.vaultRename)!({}, 'chats/a.md', 'chats/b.md');
    expect(events).toEqual([{ kind: 'rename', path: 'chats/b.md', vaultId: 'active', from: { vaultId: 'active', path: 'chats/a.md' } }]);
  });

  it('into another vault names the former vault, then every vault is read again', async () => {
    const { events, full } = setup();
    await handlers.get(IPC_CHANNELS.vaultRename)!({}, 'chats/a.md', 'chats/a.md', 'v1', 'v2');
    expect(events).toEqual([{ kind: 'rename', path: 'chats/a.md', vaultId: 'v2', from: { vaultId: 'v1', path: 'chats/a.md' } }]);
    expect(full).toHaveBeenCalledOnce();
  });

  it('that keeps the links names the former path as the disk spelled it', async () => {
    const { events } = setup();
    const apply = vi.spyOn(LinkRewriter.prototype, 'apply').mockResolvedValue({ path: 'new', from: 'Old', written: [], buffers: [], assets: [], failed: [] });
    await handlers.get(IPC_CHANNELS.vaultRenameWithLinks)!({ sender: { id: 1, isDestroyed: () => true } }, { fromRel: 'old', toRel: 'new' });
    apply.mockRestore();
    expect(events).toEqual([{ kind: 'rename', path: 'new', vaultId: 'active', from: { vaultId: 'active', path: 'Old' } }]);
  });
});
