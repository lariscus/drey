import * as fsp from 'node:fs/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VaultStatus } from '../../shared/ipc-api';

vi.mock('node:fs/promises', async (original) => ({ ...(await original<typeof import('node:fs/promises')>()), lstat: vi.fn() }));

import { entryExistsIn, landingRefusal, type LandingVault } from './landing';

const failing = (code: string) => (): Promise<never> => Promise.reject(Object.assign(new Error(code), { code }));
const VAULT: LandingVault = {
  listVaults: () => [{ id: 'v', name: 'Notes', path: '/vault', exists: true, active: true } as VaultStatus],
  getActiveVaultId: () => 'v',
  realPath: failing('ENOENT'),
};

afterEach(() => vi.mocked(fsp.lstat).mockReset());

describe('whether a place is free', () => {
  it('is free only when the disk says that nothing is there', async () => {
    vi.mocked(fsp.lstat).mockImplementation(failing('ENOENT'));
    expect(await entryExistsIn(VAULT, 'a.md', 'v')).toBe(false);
  });

  it('is not known after any other read error, nor in a vault that is not registered', async () => {
    vi.mocked(fsp.lstat).mockImplementation(failing('EPERM'));
    await expect(entryExistsIn(VAULT, 'a.md', 'v')).rejects.toThrow('EPERM');
    await expect(entryExistsIn(VAULT, 'a.md', 'gone')).rejects.toThrow('gone');
    await expect(entryExistsIn(VAULT, '../a.md', 'v')).rejects.toThrow('inside the vault');
  });

  it('looks in a vault of a project that was left too', async () => {
    vi.mocked(fsp.lstat).mockImplementation(failing('ENOENT'));
    const left = { ...VAULT, listAllVaults: () => [{ id: 'left', name: 'Left', path: '/left', exists: true, active: false } as VaultStatus] };
    expect(await entryExistsIn(left, 'a.md', 'left')).toBe(false);
  });

  it('refuses a change where that is not known', async () => {
    vi.mocked(fsp.lstat).mockImplementation(failing('EPERM'));
    expect(await landingRefusal(VAULT, 'a.md', 'v')).toContain('could not be checked');
    expect(await landingRefusal(VAULT, 'a.md', 'gone')).toContain('could not be checked');
  });
});
