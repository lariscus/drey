import { afterEach, beforeEach, describe, vi } from 'vitest';
import { ignoredRenameCases } from '../test-support/ignored-rename-cases';
import { createTempVaults, type TempVaults } from './testing/temp-vaults';

const env = vi.hoisted(() => ({ userData: '' }));

vi.mock('electron', () => ({
  app: { getPath: () => env.userData },
  dialog: {},
  shell: {},
  BrowserWindow: { getAllWindows: () => [] },
}));

import { VaultManager } from './vault-manager';

/** A rename reads a link as the editor does: what git ignores comes after everything else (ADR-0116). */
let vaults: TempVaults;

beforeEach(() => {
  vaults = createTempVaults();
  env.userData = vaults.userData;
  vaults.put(vaults.a, '.git/HEAD', '');
  vaults.put(vaults.a, '.gitignore', 'dist/\n');
});

afterEach(() => {
  vaults.dispose();
});

describe('a rename in a vault with ignored notes, by Drey', () => {
  ignoredRenameCases(() => ({
    make: () => new VaultManager(),
    put: (rel, content) => vaults.put(vaults.a, rel, content),
    read: (rel) => vaults.read(vaults.a, rel),
  }));
});
