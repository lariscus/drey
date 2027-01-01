import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const electronMock = vi.hoisted(() => ({ userData: '' }));
vi.mock('electron', () => ({
  app: { getPath: () => electronMock.userData },
  dialog: {},
  shell: {},
  BrowserWindow: { getAllWindows: () => [] },
}));

import { locateInVaults } from '../external-open-paths';
import { VaultManager } from '../vault-manager';
import { WorkspaceManager } from '../workspace';
import { judgeOutside } from '../../shared/node/outside-path';

/**
 * One folder has several names: its own, one through a link, and on Windows a short one (`RUNNER~1`), which the temp
 * folder of some computers is given in. Whichever of them the workspace was made with and the file is opened by, the
 * marks hold.
 */
let given = '';
let names: Readonly<Record<string, string>>;

beforeEach(() => {
  given = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-names-'));
  electronMock.userData = path.join(given, 'userData');
  for (const folder of ['userData', 'work/Diary', 'work/Shut', 'work/open']) {
    fs.mkdirSync(path.join(given, folder), { recursive: true });
    fs.writeFileSync(path.join(given, folder, 'n.md'), '# Note');
  }
  fs.symlinkSync(path.join(given, 'work'), path.join(given, 'door'), 'junction');
  names = { 'as given': path.join(given, 'work'), 'its own': fs.realpathSync.native(path.join(given, 'work')), 'a link': path.join(given, 'door') };
});
afterEach(() => fs.rmSync(given, { recursive: true, force: true }));

const NAMES = ['as given', 'its own', 'a link'];
const PAIRS = NAMES.flatMap((made) => NAMES.map((opened) => ({ made, opened })));

describe('a workspace folder with several names', () => {
  it.each(PAIRS)('made by $made and opened by $opened: Private and Deny hold', async ({ made, opened }) => {
    const vaults = new VaultManager();
    const manager = new WorkspaceManager(vaults, path.join(electronMock.userData, 'workspace-config.json'));
    const created = await manager.create({ name: 'Work', mainFolder: names[made]!, existingFolder: true, folders: [], readOnlyFolders: [] });
    if (!created.ok) {
      throw new Error(created.error);
    }
    manager.update(created.id, { piaChange: { op: 'set', list: 'folders', key: 'main/Diary', state: 'local' } });
    manager.update(created.id, { piaChange: { op: 'set', list: 'folders', key: 'main/Shut', state: 'none' } });
    const file = (folder: string): string => path.join(names[opened]!, folder, 'n.md');
    const judge = (folder: string, mayReadPrivate: boolean): ReturnType<typeof judgeOutside> => judgeOutside(vaults.listWorkspaces(), file(folder), mayReadPrivate);

    expect(await judge('Diary', false)).toEqual({ refusal: 'closed', private: false });
    expect(await judge('Diary', true)).toEqual({ refusal: null, private: true });
    expect(await judge('Shut', true)).toEqual({ refusal: 'closed', private: false });
    expect(await judge('open', false)).toEqual({ refusal: null, private: false });
    expect(locateInVaults(vaults.listVaults(), file('Diary'))?.path).toBe('Diary/n.md');
  });
});
