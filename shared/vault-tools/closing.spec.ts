import { describe, expect, it } from 'vitest';
import { VaultTools, type VaultToolDeps } from './vault-tools';

describe('the vault tools while Drey closes', () => {
  const tools = (closing: boolean): VaultTools =>
    new VaultTools({ vault: { listVaults: () => [], getActiveVaultId: () => null }, getTaskProvider: () => null, getConfig: () => ({ mcp: { yolo: true } }), closing: () => closing } as unknown as VaultToolDeps);

  it('refuses every tool that changes something, for each caller', async () => {
    for (const name of ['vault_write', 'vault_edit', 'vault_move', 'vault_delete', 'vault_comment_add']) {
      const result = await tools(true).call(name, { path: 'a.md' });
      expect([result.isError, result.content[0]?.text]).toEqual([true, 'Error: Drey is closing, so nothing is changed any more.']);
    }
  });

  it('goes on reading, and refuses nothing while Drey stays', async () => {
    const texts = [await tools(true).call('vault_list', {}), await tools(false).call('vault_write', { path: 'a.md' })].map((result) => result.content[0]?.text ?? '');
    expect(texts.join()).not.toContain('Drey is closing');
  });
});
