import { describe, expect, it } from 'vitest';
import type { MainPluginContext, VaultChangeEvent } from '../../shared/plugin-api';
import { createSearchPart } from './search-part';

const NOTE = '## Plan #home\nalpha\n';

describe('the section index and another workspace', () => {
  it('keeps no index for a vault the active workspace does not list', async () => {
    let search: (query: unknown, scope: unknown) => Promise<readonly { vaultId?: string }[]> = async () => [];
  const handlers = new Map<string, (payload?: unknown) => unknown>();
  let changed: (event: VaultChangeEvent) => void = () => undefined;
  let saved: (event: { vaultId: string; path: string; content: string }) => void = () => undefined;
  const ctx = {
    appConfig: { get: () => ({ templates: { dir: 'templates', promptsDir: 'prompts' }, vault: { linkFallbackVaults: [] } }) },
    config: { get: async () => undefined },
    save: { onNoteSaved: (hook: typeof saved) => (saved = hook) },
    ipc: { handle: (method: string, handler: (payload?: unknown) => unknown) => handlers.set(method, handler), emit: () => undefined },
    log: () => undefined,
    search: { registerSectionSearch: (provider: { search: typeof search }) => (search = provider.search), notifyChanged: () => undefined },
    vault: {
      onChanged: (hook: typeof changed) => (changed = hook),
      // `other` is a vault of another workspace: known to the device, not listed.
      listVaults: async () => [{ id: 'mine', name: 'Mine', active: true }],
      read: async () => NOTE,
      sweepNotes: async (request: { take(note: { path: string; content: string; stamp: { mtimeMs: number; size: number } }): void }) => {
        request.take({ path: 'a.md', content: NOTE, stamp: { mtimeMs: 1, size: 1 } });
        return ['a.md'];
      },
    },
  } as unknown as MainPluginContext;
  await createSearchPart(null).activate(ctx);
  const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
  /** Every way another workspace's vault can be named to the index. */
  const announceOther = async (): Promise<void> => {
    changed({ kind: 'write', vaultId: 'other', path: 'a.md' } as VaultChangeEvent);
    changed({ kind: 'refresh', vaultId: 'other' } as VaultChangeEvent);
    saved({ vaultId: 'other', path: 'b.md', content: NOTE });
    await settle();
  };
    changed({ kind: 'write', vaultId: 'mine', path: 'a.md' } as VaultChangeEvent);
    changed({ kind: 'refresh', vaultId: 'mine' } as VaultChangeEvent);
    await announceOther();
    const hits = await search({ tags: [], text: 'alpha' }, { kind: 'all' });
    expect(hits.map((hit) => hit.vaultId)).toEqual(['mine']);
  });

  it('shows no note of the workspace that was left while the new vaults are still read', async () => {
    let provider: { search(query: unknown, scope: unknown): Promise<readonly { vaultId?: string }[]> };
    let changed: (event: VaultChangeEvent) => void = () => undefined;
    let open = 'first';
    let finish: () => void = () => undefined;
    const slow = new Promise<void>((resolve) => (finish = resolve));
    const ctx = {
      appConfig: { get: () => ({ templates: { dir: 'templates', promptsDir: 'prompts' }, vault: { linkFallbackVaults: [] } }) },
      config: { get: async () => undefined },
      save: { onNoteSaved: () => undefined },
      ipc: { handle: () => undefined, emit: () => undefined },
      log: () => undefined,
      search: { registerSectionSearch: (given: typeof provider) => (provider = given), notifyChanged: () => undefined },
      vault: {
        onChanged: (hook: typeof changed) => (changed = hook),
        listVaults: async () => [{ id: open, name: open, active: true }],
        read: async () => NOTE,
        sweepNotes: async (request: { vaultId: string; take(note: unknown): void }) => {
          await (request.vaultId === 'second' ? slow : undefined);
          request.take({ path: 'a.md', content: NOTE, stamp: { mtimeMs: 1, size: 1 } });
          return ['a.md'];
        },
      },
    } as unknown as MainPluginContext;
    await createSearchPart(null).activate(ctx);
    const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
    const found = async (): Promise<unknown[]> => (await provider.search({ tags: [], text: 'alpha' }, { kind: 'all' })).map((hit) => hit.vaultId);
    changed({ kind: 'refresh' });
    await settle();
    expect(await found()).toEqual(['first']);
    open = 'second';
    changed({ kind: 'refresh' });
    await settle();
    expect(await found()).toEqual([]);
    finish();
    await settle();
    expect(await found()).toEqual(['second']);
  });
});
