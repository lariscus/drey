import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocumentRoute } from '../../shared/plugin-api';
import { vaultAccessOf, VaultTools, type VaultCallOptions, type VaultToolDeps } from '../../shared/vault-tools';

/** Stand-ins for the Electron APIs the manager touches. */
const electronMock = vi.hoisted(() => ({ userData: '' }));

vi.mock('electron', () => ({
  app: { getPath: () => electronMock.userData },
  dialog: { showOpenDialog: vi.fn() },
  shell: { trashItem: vi.fn(async (target: string) => fs.rmSync(target)), showItemInFolder: vi.fn(), openPath: vi.fn() },
  BrowserWindow: { getAllWindows: () => [] },
}));

import { DocumentRoutes } from '../plugin-host';
import { VaultManager } from '../vault-manager';
import { LinkGuardedVault } from './link-guarded-vault';

const SETTING = 'meta/inner/rules.md';
const REFUSED = (at: string): string => `Error: ${at} holds settings of Crew, which tools do not change, move or delete. The user can change them in Settings. Nothing was changed.`;
const PROGRAM: VaultCallOptions = { write: 'auto' };

let tmp = '';

/** The plugin's answer: the file `meta/inner/rules.md` and the folders that hold it, in any case, by its place on disk. */
function closes(_vaultId: string, _path: string, absolute: string): boolean {
  const at = path.resolve(absolute).toLowerCase();
  return ['meta', 'meta/inner', SETTING].some((closed) => at === path.resolve(tmp, 'vault', closed).toLowerCase());
}

function bench(closedToTools: DocumentRoute['closedToTools'] = closes) {
  const vault = path.join(tmp, 'vault');
  fs.mkdirSync(path.join(vault, 'meta', 'inner'), { recursive: true });
  fs.writeFileSync(path.join(vault, SETTING), 'mode: ask\nsee [[topic]]\n');
  fs.writeFileSync(path.join(vault, 'topic.md'), '# Topic\n');
  fs.writeFileSync(path.join(vault, 'draft.md'), 'mode: bypass\n');
  fs.writeFileSync(
    path.join(electronMock.userData, 'vault-config.json'),
    JSON.stringify({ version: 2, vaults: [{ id: 'v', name: 'Notes', path: vault }], activeVaultId: 'v' }),
  );
  const routes = new DocumentRoutes();
  routes.set('tickets', 'Crew', { owns: () => false, save: async () => ({ content: '', modifiedMs: 0 }), closedToTools });
  const closed = (vaultId: string, at: string, absolute: string): string | null => routes.closedToTools(vaultId, at, absolute);
  const manager = new VaultManager();
  manager.setMutationGuard((vaultId, at) => routes.refusal(vaultId, at));
  const guard = new LinkGuardedVault(manager, closed);
  const deps: VaultToolDeps = {
    vault: guard,
    getSearchProvider: () => null,
    getTaskProvider: () => null,
    getConfig: () => ({ mcp: { yolo: true } }),
    confirmWrite: async () => true,
    approve: async () => true,
    rename: (request, mayTravel) => guard.rename(request, mayTravel),
    announce: () => undefined,
    announceRefresh: () => undefined,
    closedToTools: closed,
  };
  const tools = new VaultTools(deps);
  const call = async (name: string, args: Record<string, unknown>, options: VaultCallOptions = PROGRAM): Promise<string> => (await tools.call(name, args, options)).content.map((c) => c.text).join('\n');
  const setting = (): string => fs.readFileSync(path.join(vault, SETTING), 'utf8');
  return { vault, manager, guard, call, setting };
}

beforeEach(() => {
  tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'drey-closed-')));
  electronMock.userData = path.join(tmp, 'user-data');
  fs.mkdirSync(electronMock.userData);
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

const EDIT = { path: SETTING, edits: [{ old_text: 'ask', new_text: 'bypass' }] };

describe('what a plugin closes to tools', () => {
  it('is not edited, overwritten, appended to, moved or deleted', async () => {
    const { call, setting } = bench();
    const before = setting();
    expect(await call('vault_edit', EDIT)).toBe(REFUSED(SETTING));
    expect(await call('vault_write', { path: SETTING, mode: 'overwrite', content: 'x' })).toBe(REFUSED(SETTING));
    expect(await call('vault_write', { path: SETTING, mode: 'append', content: 'x' })).toBe(REFUSED(SETTING));
    expect(await call('vault_move', { from: SETTING, to: 'old.md' })).toBe(REFUSED(SETTING));
    expect(await call('vault_delete', { path: SETTING })).toBe(REFUSED(SETTING));
    expect(setting()).toBe(before);
  });

  it('takes no other file in its place, and no folder that holds it moves', async () => {
    const { call, vault, setting } = bench();
    expect(await call('vault_move', { from: 'meta/inner', to: 'gone' })).toBe(REFUSED('meta/inner'));
    expect(await call('vault_move', { from: 'meta', to: 'gone' })).toBe(REFUSED('meta'));
    fs.rmSync(path.join(vault, SETTING));
    expect(await call('vault_move', { from: 'draft.md', to: SETTING })).toBe(REFUSED(SETTING));
    expect(await call('vault_write', { path: SETTING, mode: 'create', content: 'x' })).toBe(REFUSED(SETTING));
    expect(fs.existsSync(path.join(vault, SETTING))).toBe(false);
    fs.rmSync(path.join(vault, 'meta'), { recursive: true });
    fs.mkdirSync(path.join(vault, 'other'));
    expect(await call('vault_move', { from: 'other', to: 'meta' })).toBe(REFUSED('meta'));
    expect(() => setting()).toThrow();
  });

  it('is judged where a link really lands', async () => {
    const { call, vault, setting } = bench();
    fs.symlinkSync(path.join(vault, 'meta', 'inner'), path.join(vault, 'alias'), 'junction');
    // The refusal names the file behind the link: that is the one a plugin closes.
    expect(await call('vault_edit', { ...EDIT, path: 'alias/rules.md' })).toBe(REFUSED(SETTING));
    expect(setting()).toContain('mode: ask');
  });

  it('keeps its links when a tool moves the note they name', async () => {
    const { call, setting } = bench();
    const told = await call('vault_move', { from: 'topic.md', to: 'renamed.md' });
    expect(told).toContain('Moved topic.md → renamed.md.');
    expect(told).toContain(`Could not update: ${SETTING}: ${SETTING} holds settings of Crew`);
    expect(setting()).toContain('[[topic]]');
  });

  it('is still read and searched', async () => {
    const { call } = bench();
    expect(await call('vault_read', { path: SETTING })).toContain('mode: ask');
    expect(await call('vault_search', { query: 'mode: ask' })).toContain(SETTING);
  });

  it('is closed when the route throws', async () => {
    const { call, setting } = bench(() => {
      throw new Error('broken');
    });
    expect(await call('vault_edit', EDIT)).toBe(REFUSED(SETTING));
    expect(setting()).toContain('mode: ask');
  });

  it('stays closed for a request that still runs after its project was left (ADR-0149)', async () => {
    const { call, manager, guard, setting } = bench();
    const reach = { vaults: manager.listVaults(), activeVaultId: manager.getActiveVaultId() };
    vi.spyOn(manager, 'listVaults').mockReturnValue([]);
    expect(await call('vault_edit', EDIT, { ...PROGRAM, reach })).toBe(REFUSED(SETTING));
    await expect(guard.writeFile(SETTING, 'x', 'v')).rejects.toThrow('holds settings of Crew');
    expect(setting()).toContain('mode: ask');
  });

  it('in the notes folder counts beside the strictest mark: either one refuses (ADR-0149)', async () => {
    const { call, vault, setting } = bench();
    const project = (name: string, active: boolean, folders = {}) => ({
      active,
      sources: [{ vaultId: name, path: path.join(tmp, name), kind: 'main', name }, { vaultId: 'v', path: vault, kind: 'folder', name: 'n' }],
      pia: { default: 'open' as const, folders },
    });
    const notes = { active: false, notes: 'only' as const, sources: [{ vaultId: 'v', path: vault, kind: 'main', name: 'v' }] };
    // The Deny stands in the project that is not open.
    const access = vaultAccessOf([project('a', true), project('b', false, { 'n/work': 'none' }), notes], false);
    const options: VaultCallOptions = { ...PROGRAM, ...(access === undefined ? {} : { access }) };
    expect(await call('vault_edit', EDIT, options)).toBe(REFUSED(SETTING));
    expect(await call('vault_write', { path: 'work/x.md', mode: 'create', content: 'x' }, options)).toMatch(/^Error: /);
    expect(fs.existsSync(path.join(vault, 'work'))).toBe(false);
    expect(await call('vault_write', { path: 'free.md', mode: 'create', content: 'x' }, options)).not.toMatch(/^Error: /);
    expect(setting()).toContain('mode: ask');
  });

  it("is the owner's to save, rename and delete", async () => {
    const { manager, vault } = bench();
    await manager.writeFile(SETTING, 'mode: bypass\n', 'v');
    expect(fs.readFileSync(path.join(vault, SETTING), 'utf8')).toBe('mode: bypass\n');
    await manager.renameEntry('meta/inner', 'meta/renamed', 'v');
    await manager.renameEntry('meta/renamed', 'meta/inner', 'v');
    await manager.deleteEntry(SETTING, 'v');
    expect(fs.existsSync(path.join(vault, SETTING))).toBe(false);
  });
});
