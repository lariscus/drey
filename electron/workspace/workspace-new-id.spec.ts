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

import { VaultManager } from '../vault-manager';
import { WorkspaceManager } from './workspace-manager';

/** What the window keeps per workspace stays when one is removed: a new one must not find it under its own id. */
describe('the id of a new workspace', () => {
  let tmp = '';
  let manager: WorkspaceManager;

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-new-id-'));
    electronMock.userData = path.join(tmp, 'userData');
    fs.mkdirSync(electronMock.userData);
    manager = new WorkspaceManager(new VaultManager(), path.join(electronMock.userData, 'workspace-config.json'));
    manager.start();
  });
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const create = async (folder: string, usedIds?: readonly string[]): Promise<string> => {
    const made = await manager.create({ name: 'Notes', mainFolder: path.join(tmp, folder), folders: [], readOnlyFolders: [], ...(usedIds === undefined ? {} : { usedIds }) });
    return made.ok ? made.id : made.error;
  };

  it('is not that of a removed one, which gets its own back when its folder is added again', async () => {
    expect(await create('first')).toBe('notes');
    manager.forget('notes');
    expect(await create('second', ['notes'])).toBe('notes-2');
    expect(await manager.openFolder(path.join(tmp, 'first'))).toEqual({ ok: true, id: 'notes' });
    expect(manager.state().workspaces.map((w) => w.id).sort()).toEqual(['notes', 'notes-2']);
  });
});
