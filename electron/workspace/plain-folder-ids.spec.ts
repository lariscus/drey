import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const electronMock = vi.hoisted(() => ({ userData: '' }));

vi.mock('electron', () => ({
  app: { getPath: () => electronMock.userData },
  dialog: { showOpenDialog: vi.fn() },
  shell: { trashItem: vi.fn(), showItemInFolder: vi.fn(), openPath: vi.fn() },
  BrowserWindow: { getAllWindows: () => [] },
}));

import { VaultManager } from '../vault-manager';
import { WorkspaceManager } from './workspace-manager';

let tmp = '';
const at = (...parts: string[]): string => path.join(tmp, ...parts);
const start = (): { vaults: VaultManager; manager: WorkspaceManager } => {
  const vaults = new VaultManager();
  const manager = new WorkspaceManager(vaults, at('userData', 'workspace-config.json'));
  manager.start();
  return { vaults, manager };
};

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-plain-ids-'));
  electronMock.userData = at('userData');
  for (const folder of ['userData', 'notes', 'later']) fs.mkdirSync(at(folder));
  const vaults = [
    { id: 'vnotes00001', name: 'Notes', path: at('notes') },
    { id: 'vlater00001', name: 'Later', path: at('later') },
  ];
  fs.writeFileSync(at('userData', 'vault-config.json'), JSON.stringify({ version: 2, vaults, activeVaultId: 'vnotes00001' }));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

/** Earlier versions, drafts and tabs are kept under a folder's id: with a new one they would be out of reach. */
it('a folder that becomes a workspace keeps the id it had as a plain vault, also after a restart', async () => {
  const first = start();
  await first.manager.create({ name: 'Notes', mainFolder: at('notes'), existingFolder: true, folders: [], readOnlyFolders: [] });
  expect(first.vaults.listAllVaults().map((v) => v.id)).toEqual(['vnotes00001']);

  const second = start();
  await second.manager.create({ name: 'Later', mainFolder: at('later'), existingFolder: true, folders: [], readOnlyFolders: [] });
  expect(second.vaults.listAllVaults().map((v) => v.id).sort()).toEqual(['vlater00001', 'vnotes00001']);
});
