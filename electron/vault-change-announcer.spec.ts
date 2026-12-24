import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ BrowserWindow: {} }));

import type { PluginHost } from './plugin-host';
import { VaultChangeAnnouncer } from './vault-change-announcer';

function harness() {
  const events: unknown[] = [];
  const pushes: unknown[] = [];
  const host = { emitVaultChange: (event: unknown) => events.push(event) } as unknown as PluginHost;
  const window = { webContents: { send: (_channel: string, push: unknown) => pushes.push(push) } } as never;
  return { events, pushes, announcer: new VaultChangeAnnouncer(() => host, () => window) };
}

describe('a moved file', () => {
  it('is named with its former path before the old path is named as gone', () => {
    const h = harness();
    h.announcer.announceExternal({ vaultId: 'v1', changedPaths: ['b.md'], deletedPaths: ['a.md'], moved: [{ from: 'a.md', to: 'b.md' }] });
    expect(h.events).toEqual([
      { kind: 'rename', path: 'b.md', vaultId: 'v1', from: { vaultId: 'v1', path: 'a.md' } },
      { kind: 'write', path: 'b.md', vaultId: 'v1' },
      { kind: 'delete', path: 'a.md', vaultId: 'v1' },
    ]);
  });

  it('is named too when the batch is too large for its paths', () => {
    const h = harness();
    h.announcer.announceFullRefresh('v1', false, [{ from: 'a.md', to: 'b.md' }]);
    expect(h.events).toEqual([{ kind: 'rename', path: 'b.md', vaultId: 'v1', from: { vaultId: 'v1', path: 'a.md' } }, { kind: 'refresh', vaultId: 'v1' }]);
  });

  it('by a tool is one rename and one push over its vault', () => {
    const h = harness();
    h.announcer.announceRename('v1', { from: 'old', to: 'new' });
    expect(h.events).toEqual([{ kind: 'rename', path: 'new', vaultId: 'v1', from: { vaultId: 'v1', path: 'old' } }]);
    expect(h.pushes).toEqual([{ vaultId: 'v1', seq: 1 }]);
  });
});
