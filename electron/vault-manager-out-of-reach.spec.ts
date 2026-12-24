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

describe('a vault whose folder is not there (its drive is disconnected)', () => {
  let vaults: TempVaults;
  let manager: VaultManager;

  beforeEach(() => {
    vaults = createTempVaults();
    env.userData = vaults.userData;
    manager = new VaultManager();
    fs.writeFileSync(path.join(vaults.a, 'a.md'), 'x');
  });

  afterEach(() => vaults.dispose());

  it('answers a missing file only while the folder is there', async () => {
    expect(await manager.readFileIfPresent('gone.md')).toBeNull();
    fs.renameSync(vaults.a, `${vaults.a}-off`);
    await expect(manager.readFileIfPresent('a.md')).rejects.toThrow('cannot be reached');
    fs.renameSync(`${vaults.a}-off`, vaults.a);
  });

  it('reports a delete as failed instead of done', async () => {
    fs.renameSync(vaults.a, `${vaults.a}-off`);
    await expect(manager.deleteEntry('a.md')).rejects.toThrow('cannot be reached');
    fs.renameSync(`${vaults.a}-off`, vaults.a);
    expect(await manager.deleteEntry('a.md')).toEqual({ trashed: false });
  });
});
