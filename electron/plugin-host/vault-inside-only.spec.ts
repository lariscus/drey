import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** Stand-ins for the Electron APIs the manager touches. */
const electronMock = vi.hoisted(() => ({ userData: '' }));

vi.mock('electron', () => ({
  app: { getPath: () => electronMock.userData },
  dialog: { showOpenDialog: vi.fn() },
  shell: { trashItem: vi.fn(), showItemInFolder: vi.fn(), openPath: vi.fn() },
  BrowserWindow: { getAllWindows: () => [] },
}));

import { VaultManager } from '../vault-manager';
import { DocumentRoutes } from './document-routes';
import { ManagedVaults } from './managed-vaults';
import { buildVaultContext } from './plugin-context';

/** L1 (ADR-0141): the host always has a read point — outside a workspace it gates nothing. */
const NO_GATE = { readsPrivate: () => false, access: () => undefined, folders: () => ({ closed: [], marked: [], neverRead: [], unread: [] }), route: () => ({ readsPrivate: false, check: () => undefined }) };

let tmp = '';

/** D-274, SDK 1.173: `ctx.vault` over a real vault whose `templates/shared` is a junction to a folder outside it. */
function context(announceExternal = vi.fn(), documentRoutes = new DocumentRoutes()): { ctx: ReturnType<typeof buildVaultContext>; outside: string; vault: string } {
  const vault = path.join(tmp, 'vault');
  const outside = path.join(tmp, 'outside');
  fs.mkdirSync(path.join(vault, 'templates'), { recursive: true });
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'old.md'), 'old');
  fs.symlinkSync(outside, path.join(vault, 'templates', 'shared'), 'junction');
  fs.writeFileSync(
    path.join(electronMock.userData, 'vault-config.json'),
    JSON.stringify({ version: 2, vaults: [{ id: 'v', name: 'Notes', path: vault }], activeVaultId: 'v' }),
  );
  const ctx = buildVaultContext(
    'assistant',
    {
      vaultManager: new VaultManager(),
      readPoint: NO_GATE,
      vaultAnnouncer: () => ({ announceExternal }) as never,
      confirmWrite: undefined,
      managedVaults: new ManagedVaults(),
      documentRoutes,
      registerVaultAt: (async (folderPath: string) => folderPath) as never,
    },
    'Assistant',
    () => () => undefined,
  );
  return { ctx, outside, vault };
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-d274-tpl-'));
  electronMock.userData = path.join(tmp, 'user-data');
  fs.mkdirSync(electronMock.userData);
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('D-274 — a model write of a plugin never lands outside the vault through a folder link', () => {
  it('names the refusal before anything is shown, for a new and for an existing file behind the link', async () => {
    const { ctx } = context();
    await expect(ctx.landingRefusal('templates/shared/x.md')).resolves.toBe('templates/shared/x.md lies behind a link that leads outside the vault — nothing was changed');
    await expect(ctx.landingRefusal('templates/shared/old.md')).resolves.toMatch(/outside the vault/);
    await expect(ctx.landingRefusal('templates/own.md')).resolves.toBeNull();
  });

  it('refuses an insideOnly write and delete behind the link and leaves the outside folder as it was', async () => {
    const { ctx, outside } = context();
    await expect(ctx.writeAnnounced('templates/shared/x.md', 'new', { insideOnly: true })).rejects.toThrow(/outside the vault/);
    await expect(ctx.writeAnnounced('templates/shared/old.md', 'over', { insideOnly: true })).rejects.toThrow(/outside the vault/);
    await expect(ctx.delete('templates/shared/old.md', { insideOnly: true })).rejects.toThrow(/outside the vault/);
    expect(fs.readdirSync(outside)).toEqual(['old.md']);
    expect(fs.readFileSync(path.join(outside, 'old.md'), 'utf-8')).toBe('old');
  });

  it('writes inside the vault with insideOnly, and a plugin write without it is resolved by its name as before', async () => {
    const { ctx, outside, vault } = context();
    await ctx.writeAnnounced('templates/own.md', 'mine', { insideOnly: true });
    expect(fs.readFileSync(path.join(vault, 'templates', 'own.md'), 'utf-8')).toBe('mine');
    await ctx.writeAnnounced('templates/shared/plain.md', 'plain');
    expect(fs.readFileSync(path.join(outside, 'plain.md'), 'utf-8')).toBe('plain');
  });

  it('refuses an insideOnly write, rewrite and delete of what a plugin closes to tools, and no write without it (SDK 1.222)', async () => {
    const routes = new DocumentRoutes();
    routes.set('tickets', 'Crew', { owns: () => false, save: async () => ({ content: '', modifiedMs: 0 }), closedToTools: (_vaultId, at) => at === 'templates/own.md' });
    const { ctx, vault } = context(vi.fn(), routes);
    const own = path.join(vault, 'templates', 'own.md');
    fs.writeFileSync(own, 'mine');
    await expect(ctx.landingRefusal('templates/own.md')).resolves.toBe('templates/own.md holds settings of Crew, which tools do not change, move or delete. The user can change them in Settings. Nothing was changed');
    await expect(ctx.writeAnnounced('templates/own.md', 'over', { insideOnly: true })).rejects.toThrow(/holds settings of Crew/);
    await expect(ctx.rewrite('templates/own.md', () => 'over', { insideOnly: true })).rejects.toThrow(/holds settings of Crew/);
    await expect(ctx.delete('templates/own.md', { insideOnly: true })).rejects.toThrow(/holds settings of Crew/);
    expect(fs.readFileSync(own, 'utf-8')).toBe('mine');
    await ctx.writeAnnounced('templates/own.md', 'the owner');
    expect(fs.readFileSync(own, 'utf-8')).toBe('the owner');
  });

  it('refuses it also in a project left while the plugin still works (ADR-0149)', async () => {
    const routes = new DocumentRoutes();
    routes.set('tickets', 'Crew', { owns: () => false, save: async () => ({ content: '', modifiedMs: 0 }), closedToTools: () => true });
    const { ctx } = context(vi.fn(), routes);
    const listed = vi.spyOn(VaultManager.prototype, 'listVaults').mockReturnValue([]);
    await expect(ctx.writeAnnounced('templates/own.md', 'over', { insideOnly: true, vaultId: 'v' })).rejects.toThrow(/holds settings of Crew/);
    listed.mockRestore();
  });

  it('rewrites a note in place and announces it, and announces nothing when nothing changed', async () => {
    const announce = vi.fn();
    const { ctx, vault } = context(announce);
    const own = path.join(vault, 'templates', 'own.md');
    fs.writeFileSync(own, 'mine\r\n');
    await expect(ctx.rewrite('templates/own.md', () => null)).resolves.toEqual({ kind: 'unchanged' });
    expect(announce).not.toHaveBeenCalled();
    await expect(ctx.rewrite('templates/own.md', (text) => text.replace('mine', 'ours'), { insideOnly: true })).resolves.toEqual({
      kind: 'written',
      content: 'ours\n',
    });
    expect(fs.readFileSync(own, 'utf-8')).toBe('ours\r\n');
    expect(announce.mock.calls).toEqual([[{ vaultId: 'v', changedPaths: ['templates/own.md'], deletedPaths: [] }]]);
  });

  it('refuses an insideOnly rewrite behind the link before the text is handed over', async () => {
    const announce = vi.fn();
    const { ctx, outside } = context(announce);
    const change = vi.fn(() => 'over');
    await expect(ctx.rewrite('templates/shared/old.md', change, { insideOnly: true })).rejects.toThrow(/outside the vault/);
    expect(change).not.toHaveBeenCalled();
    expect(announce).not.toHaveBeenCalled();
    expect(fs.readFileSync(path.join(outside, 'old.md'), 'utf-8')).toBe('old');
  });
});
