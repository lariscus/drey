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

import { denyUnreadable, piaUnreadable } from '../../packages/workspace/src/index';
import { decideAccess, isClosed, vaultAccessOf } from '../../shared/vault-tools';
import { VaultManager } from '../vault-manager';
import { WorkspaceManager } from './workspace-manager';

let tmp = '';

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-kept-'));
  electronMock.userData = path.join(tmp, 'userData');
  for (const folder of ['userData', 'notes', 'other', 'more']) {
    fs.mkdirSync(path.join(tmp, folder));
  }
});

afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

interface Made {
  readonly vaults: VaultManager;
  readonly manager: WorkspaceManager;
  readonly id: string;
  readonly file: string;
}

async function workspace(): Promise<Made> {
  const vaults = new VaultManager();
  const manager = new WorkspaceManager(vaults, path.join(electronMock.userData, 'workspace-config.json'));
  const result = await manager.create({ name: 'Notes', mainFolder: path.join(tmp, 'notes'), folders: [path.join(tmp, 'other')], readOnlyFolders: [] });
  if (!result.ok) {
    throw new Error(result.error);
  }
  return { vaults, manager, id: result.id, file: path.join(tmp, 'notes', '.drey', 'workspace.md') };
}

function editByHand(file: string, edit: (text: string) => string): void {
  fs.writeFileSync(file, edit(fs.readFileSync(file, 'utf8')));
}

const problemsOf = (manager: WorkspaceManager): readonly string[] => manager.state().workspaces[0].problems;

describe('a *Never read* list that cannot be read whole', () => {
  it.each([
    ['one entry', 'deny:\n  - geheim/\n  - "[a-z].md"'],
    ['the whole list', 'deny:\n  geheim: true'],
  ])('is kept as written through any other change, and stays unread: %s', async (_name, deny) => {
    const { manager, id, file } = await workspace();
    editByHand(file, (text) => text.replace(/^---\n/, `---\n${deny}\n`));
    manager.update(id, { color: '#93c47f' });
    manager.update(id, { piaChange: { op: 'set', list: 'folders', key: 'main/a', state: 'local' } });
    const text = fs.readFileSync(file, 'utf8');
    expect(text).toContain('#93c47f');
    expect(text).toContain(deny);
    expect(text.match(/^deny:/gm)).toHaveLength(1);
    expect(denyUnreadable(problemsOf(manager))).toBe(true);
  });

  it('is not changed from Settings, and says so', async () => {
    const { manager, id, file } = await workspace();
    editByHand(file, (text) => text.replace(/^---\n/, '---\ndeny: [geheim/, "[a-z].md"]\n'));
    const before = fs.readFileSync(file, 'utf8');
    expect(() => manager.update(id, { deny: ['geheim/', 'mehr/'] })).toThrow('cannot be read');
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
  });
});

describe('folders of a workspace that cannot be read', () => {
  const BROKEN = 'folders:\n  - other';
  const breakFolders = (file: string): void => editByHand(file, (text) => text.replace(/^folders:\n(?: .*\n)*/m, `${BROKEN}\n`));

  it('are kept as written through any other change', async () => {
    const { manager, id, file } = await workspace();
    breakFolders(file);
    manager.update(id, { color: '#93c47f' });
    expect(fs.readFileSync(file, 'utf8')).toContain('#93c47f');
    expect(fs.readFileSync(file, 'utf8')).toContain(BROKEN);
  });

  it('take no folder in and give none up until they are fixed', async () => {
    const { manager, id, file } = await workspace();
    breakFolders(file);
    const before = fs.readFileSync(file, 'utf8');
    await expect(manager.addSource(id, path.join(tmp, 'more'))).rejects.toThrow('cannot be read');
    expect(() => manager.removeSource(id, 'other')).toThrow('cannot be read');
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
  });

  it('close the workspace with the folders it had, also where another workspace holds one', async () => {
    const { vaults, manager, id, file } = await workspace();
    manager.update(id, { piaChange: { op: 'set', list: 'sources', key: 'other', state: 'none' } });
    const second = await manager.create({ name: 'More', mainFolder: path.join(tmp, 'more'), folders: [path.join(tmp, 'other')], readOnlyFolders: [] });
    if (!second.ok) {
      throw new Error(second.error);
    }
    manager.switchTo(second.id);
    breakFolders(file);
    manager.state();
    const { problems } = manager.state().workspaces.find((one) => one.id === id)!;
    expect(piaUnreadable(problems)).toBe(true);
    const other = vaults.listAllVaults().find((vault) => vault.path === path.join(tmp, 'other'))!;
    expect(isClosed(decideAccess(vaultAccessOf(vaults.listWorkspaces(), true), other.id, 'a.md'))).toBe(true);
  });
});

describe('the workspace file of a definition with a broken list', () => {
  it('is not written anew from what was read of it once it is gone', async () => {
    const { manager, id, file } = await workspace();
    editByHand(file, (text) => text.replace(/^---\n/, '---\ndeny: ["[a-z].md"]\n'));
    manager.state();
    fs.rmSync(file);
    expect(() => manager.update(id, { color: '#93c47f' })).toThrow('gone');
    expect(fs.existsSync(file)).toBe(false);
  });
});
