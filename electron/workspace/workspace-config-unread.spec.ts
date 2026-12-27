import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const electronMock = vi.hoisted(() => ({ userData: '' }));

vi.mock('electron', () => ({
  app: { getPath: () => electronMock.userData },
  dialog: { showOpenDialog: vi.fn() },
  shell: { trashItem: vi.fn(), showItemInFolder: vi.fn(), openPath: vi.fn() },
  BrowserWindow: { getAllWindows: () => [] },
}));

import { workspacesUnread } from '../../packages/workspace/src/index';
import { decideAccess, hasPrivateRule, vaultAccessOf } from '../../shared/vault-tools';
import { VaultManager } from '../vault-manager';
import { folderKey } from './workspace-config-file';
import { UNREAD_RETRY_MS, WorkspaceManager } from './workspace-manager';

/** The list of workspaces on this device cannot be read: Drey starts on plain vaults, and which of them were closed is unknown. */
let tmp = '';
let vaults: VaultManager;
let manager: WorkspaceManager;

const at = (...parts: string[]): string => path.join(tmp, ...parts);
const configFile = (): string => at('userData', 'workspace-config.json');

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-unread-'));
  electronMock.userData = at('userData');
  fs.mkdirSync(at('userData'));
  fs.mkdirSync(at('notes'));
  fs.writeFileSync(at('userData', 'vault-config.json'), JSON.stringify({ version: 2, vaults: [{ id: 'v1', name: 'Notes', path: at('notes') }], activeVaultId: 'v1' }));
});

afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

function start(config: string): void {
  fs.writeFileSync(configFile(), config);
  vaults = new VaultManager();
  manager = new WorkspaceManager(vaults, configFile());
  manager.start();
}

const ENTRY = { id: 'w', name: 'W', mainFolder: 'C:/w', definitionIn: 'main', paths: {} };

describe('a list of workspaces that cannot be read', () => {
  it.each([
    ['cut off', '{"version": 2, "works'],
    ['empty', ''],
    ['without its workspaces', JSON.stringify({ version: 2 })],
    ['with one workspace that says no folder', JSON.stringify({ version: 2, workspaces: [ENTRY, { id: 'x' }] })],
    ['with a folder that is no path', JSON.stringify({ version: 2, workspaces: [{ ...ENTRY, paths: { app: 5 } }] })],
    ['of an unknown version', JSON.stringify({ version: 3, workspaces: [] })],
  ])('closes every vault for every reader, at this start and the next: %s', (_name, config) => {
    for (const _start of [1, 2]) {
      start(config);
      expect(manager.loadProblem?.filePath).toBe(configFile());
      expect(fs.readFileSync(configFile(), 'utf8')).toBe(config);
      expect(vaults.listVaults().map((vault) => vault.name)).toEqual(['Notes']);
      const access = vaultAccessOf(vaults.listWorkspaces(), true);
      expect(decideAccess(access, 'v1', 'a.md')).toBe('none');
      expect(hasPrivateRule(access)).toBe(true);
      expect(workspacesUnread(vaults.listWorkspaces())).toBe(true);
    }
  });

  it('is not replaced by a new workspace', async () => {
    start('{');
    const made = await manager.create({ name: 'New', mainFolder: at('new'), folders: [], readOnlyFolders: [] });
    expect(made.ok).toBe(false);
    expect(fs.existsSync(at('new'))).toBe(false);
    expect(() => manager.setNewWorkspacesIn(at('here'))).toThrow('cannot be read');
    expect(fs.readFileSync(configFile(), 'utf8')).toBe('{');
  });

  it('lets no folder be renamed, moved or copied, since its mark could not go along; a file may', async () => {
    fs.mkdirSync(at('notes', 'Clients'));
    fs.writeFileSync(at('notes', 'a.md'), 'x');
    start('{');
    await expect(vaults.renameEntry('Clients', 'Customers', 'v1')).rejects.toThrow('cannot be read, so a mark could be lost');
    expect(fs.existsSync(at('notes', 'Clients'))).toBe(true);
    await vaults.renameEntry('a.md', 'b.md', 'v1');
    expect(fs.existsSync(at('notes', 'b.md'))).toBe(true);
  });

  describe('read again', () => {
    const WHOLE = (): string => JSON.stringify({ version: 2, workspaces: [{ id: 'w', name: 'W', mainFolder: at('notes'), definitionIn: 'main', paths: {} }], activeWorkspaceId: 'w', ids: { [folderKey(at('notes'))]: 'v2' } });

    beforeEach(() => {
      fs.mkdirSync(at('notes', '.drey'), { recursive: true });
      fs.writeFileSync(at('notes', '.drey', 'workspace.md'), '---\nid: w\nname: W\npia:\n  folders:\n    main/Clients: private\n---\n');
    });

    afterEach(() => void vi.useRealTimers());

    it('opens by itself for the next reader once it is repaired, with its marks, and tells the listeners', async () => {
      start('{');
      const told: boolean[] = [];
      manager.onChange((sources) => told.push(sources));
      expect(manager.state()).toMatchObject({ enabled: false, listUnread: true });
      fs.writeFileSync(configFile(), WHOLE());
      const access = vaultAccessOf(vaults.listWorkspaces(), false);
      expect([decideAccess(access, 'v2', 'a.md'), decideAccess(access, 'v2', 'Clients/a.md')]).toEqual(['open', 'local']);
      expect(manager.loadProblem).toBeNull();
      expect(manager.state().enabled).toBe(true);
      expect(manager.state().listUnread).toBeUndefined();
      await Promise.resolve();
      expect(told).toEqual([true]);
      manager.setNewWorkspacesIn(at('here'));
    });

    it('is looked at from time to time, so nobody has to ask', () => {
      vi.useFakeTimers();
      start('{');
      fs.writeFileSync(configFile(), WHOLE());
      vi.advanceTimersByTime(UNREAD_RETRY_MS);
      expect(manager.loadProblem).toBeNull();
      expect(vi.getTimerCount()).toBe(0);
    });

    it('still saves a tab that was opened meanwhile, by the id its folder had then, and lets no model read by that id', async () => {
      start('{');
      fs.writeFileSync(configFile(), WHOLE());
      const access = vaultAccessOf(vaults.listWorkspaces(), true);
      await vaults.writeFile('a.md', 'typed meanwhile', 'v1');
      expect(fs.readFileSync(at('notes', 'a.md'), 'utf8')).toBe('typed meanwhile');
      expect(decideAccess(access, 'v1', 'a.md')).toBe('none');
      await expect(vaults.writeFile('a.md', 'x', 'never-known')).rejects.toThrow('Unknown folder');
    });

    it('refuses to save by the old id in a folder that is read only', async () => {
      fs.mkdirSync(at('ref'));
      fs.writeFileSync(at('userData', 'vault-config.json'), JSON.stringify({ version: 2, vaults: [{ id: 'v1', name: 'Ref', path: at('ref') }], activeVaultId: 'v1' }));
      fs.writeFileSync(at('notes', '.drey', 'workspace.md'), '---\nid: w\nname: W\nreferences:\n  Ref: {}\n---\n');
      start('{');
      fs.writeFileSync(configFile(), JSON.stringify({ ...(JSON.parse(WHOLE()) as object), workspaces: [{ ...ENTRY, mainFolder: at('notes'), paths: { Ref: at('ref') } }] }));
      expect(vaults.listWorkspaces()[0]?.sources.map((source) => source.kind)).toEqual(['main', 'reference']);
      await expect(vaults.writeFile('a.md', 'x', 'v1')).rejects.toThrow('is read only');
      expect(fs.existsSync(at('ref', 'a.md'))).toBe(false);
    });

    it('is not written over or moved when it breaks while Drey runs', () => {
      start(WHOLE());
      fs.writeFileSync(configFile(), '{ "version": 2, half');
      expect(() => manager.setNewWorkspacesIn(at('here'))).toThrow('Nothing was saved');
      expect(fs.readFileSync(configFile(), 'utf8')).toBe('{ "version": 2, half');
      expect(fs.readdirSync(at('userData')).filter((name) => name.startsWith('workspace-config'))).toEqual(['workspace-config.json']);
      fs.rmSync(configFile());
      manager.setNewWorkspacesIn(at('here'));
      expect(fs.readFileSync(configFile(), 'utf8')).toContain('"id": "w"');
    });

    it('stays closed while the file is gone: an editor that saves takes it away for a moment', () => {
      start('{');
      fs.rmSync(configFile());
      expect(workspacesUnread(vaults.listWorkspaces())).toBe(true);
      expect(manager.loadProblem).not.toBeNull();
    });
  });

  it('leaves plain vaults open where no such list was ever written, or only the old one', () => {
    vaults = new VaultManager();
    new WorkspaceManager(vaults, configFile()).start();
    expect(vaults.listWorkspaces()).toEqual([]);
    start(JSON.stringify({ version: 1, workspaces: [] }));
    expect(vaults.listWorkspaces()).toEqual([]);
    expect(manager.loadProblem).toBeNull();
  });
});
