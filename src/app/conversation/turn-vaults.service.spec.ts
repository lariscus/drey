import { describe, expect, it } from 'vitest';
import { TurnVaultsService } from './turn-vaults.service';

/** Owner, 2026-12-20: no Vault chip — a turn reaches every vault of the workspace in front. */
describe('TurnVaultsService', () => {
  it('opens every registered vault, each once', async () => {
    const vaults = new TurnVaultsService();
    vaults.usePorts({ listVaults: () => Promise.resolve([{ id: 'notes' }, { id: 'work' }, { id: 'notes' }]) });
    expect(await vaults.vaults()).toEqual(['notes', 'work']);
  });

  it('opens none when the registry cannot be read, and rejects when strict', async () => {
    const vaults = new TurnVaultsService();
    vaults.usePorts({ listVaults: () => Promise.reject(new Error('gone')) });
    expect(await vaults.vaults()).toEqual([]);
    await expect(vaults.vaults({ strict: true })).rejects.toThrow('The list of folders could not be read: gone');
  });
});
