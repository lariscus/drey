import { describe, expect, it, vi } from 'vitest';
import type { MainPluginContext, VaultChangeEvent } from '../../../shared/plugin-api/main-plugin-api.js';
import plugin from './index.js';

async function hear(event: VaultChangeEvent): Promise<unknown[][]> {
  const emit = vi.fn();
  let listener: (event: VaultChangeEvent) => void = () => undefined;
  await plugin.activate({
    vault: {
      onChanged: (heard: typeof listener) => (listener = heard),
      listVaults: () => Promise.resolve([{ id: 'v1', active: true }, { id: 'v2', active: false }]),
    },
    ipc: { emit },
    guides: { register: () => () => undefined },
  } as unknown as MainPluginContext);
  listener(event);
  await Promise.resolve();
  return emit.mock.calls;
}

const moved = (vaultId: string): VaultChangeEvent => ({ kind: 'rename', path: 'b.md', vaultId, from: { vaultId, path: 'a.md' } });

describe('templates main', () => {
  it('tells the window a rename of the active vault', async () => {
    expect(await hear(moved('v1'))).toEqual([['renamed', { from: 'a.md', to: 'b.md' }]]);
  });

  it('says nothing of another vault', async () => {
    expect(await hear(moved('v2'))).toEqual([]);
  });
});
