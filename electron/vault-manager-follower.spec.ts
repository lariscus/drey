import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTempVaults, type TempVaults } from './testing/temp-vaults';

const env = vi.hoisted(() => ({ userData: '' }));
vi.mock('electron', () => ({
  app: { getPath: () => env.userData },
  dialog: {},
  shell: { trashItem: () => Promise.reject(new Error('no bin')) },
  BrowserWindow: { getAllWindows: () => [] },
}));

import { VaultManager } from './vault-manager';

describe('what follows the files of a vault', () => {
  let vaults: TempVaults;
  let manager: VaultManager;
  let told: string[];

  beforeEach(() => {
    vaults = createTempVaults();
    env.userData = vaults.userData;
    manager = new VaultManager();
    told = [];
    manager.setFollower({
      moved: async (from, to) => void told.push(`${from.path} > ${to.path}`),
      gone: async (at) => void told.push(`${at.path} gone`),
    });
    fs.mkdirSync(path.join(vaults.a, 'trips'));
    fs.writeFileSync(path.join(vaults.a, 'trips/a.md'), 'x');
  });

  afterEach(() => vaults.dispose());

  it('hears of a move and a deletion once they are made, a folder as one', async () => {
    await manager.renameEntry('trips/a.md', 'trips/b.md');
    await manager.renameEntry('trips', 'old');
    await manager.deleteEntry('old');
    expect(told).toEqual(['trips/a.md > trips/b.md', 'trips > old', 'old gone']);
  });

  it('hears nothing of a move that failed', async () => {
    await expect(manager.renameEntry('trips/none.md', 'trips/b.md')).rejects.toThrow('Not found');
    expect(told).toEqual([]);
  });

  it('hears that nothing of an earlier note is left where a new one is made, and nothing when a note is saved', async () => {
    await manager.writeFile('trips/a.md', 'y');
    expect(told).toEqual([]);
    await manager.writeFile('trips/new.md', 'n');
    await manager.createFile('trips/empty.md');
    await manager.copyEntry('trips/a.md', '');
    expect(told).toEqual(['trips/new.md gone', 'trips/empty.md gone', 'a.md gone']);
  });

  it('does not fail with its follower', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    manager.setFollower({ moved: () => Promise.reject(new Error('disk')), gone: () => Promise.reject(new Error('disk')) });
    expect(await manager.renameEntry('trips/a.md', 'b.md')).toBe('b.md');
  });
});
