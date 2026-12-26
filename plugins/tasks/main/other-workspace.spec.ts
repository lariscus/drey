import { describe, expect, it } from 'vitest';
import type { MainPluginContext, VaultChangeEvent } from '../../../shared/plugin-api';
import plugin from './index';
import type { TaskRecord } from '../shared/tasks';

const NOTE = '- [ ] one\n';

describe('the task index and another workspace', () => {
  it('keeps no index for a vault the active workspace does not list', async () => {
  const handlers = new Map<string, (payload?: unknown) => unknown>();
  let changed: (event: VaultChangeEvent) => void = () => undefined;
  let saved: (event: { vaultId: string; path: string; content: string }) => void = () => undefined;
  const ctx = {
    appConfig: { get: () => ({ templates: { dir: 'templates', promptsDir: 'prompts' }, vault: { linkFallbackVaults: [] } }) },
    config: { get: async () => undefined },
    save: { onNoteSaved: (hook: typeof saved) => (saved = hook) },
    ipc: { handle: (method: string, handler: (payload?: unknown) => unknown) => handlers.set(method, handler), emit: () => undefined },
    log: () => undefined,
    guides: { register: () => () => undefined },
    tasks: { registerTaskQuery: () => undefined },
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
  await plugin.activate(ctx);
  const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
  /** Every way another workspace's vault can be named to the index. */
  const announceOther = async (): Promise<void> => {
    changed({ kind: 'write', vaultId: 'other', path: 'a.md' } as VaultChangeEvent);
    changed({ kind: 'refresh', vaultId: 'other' } as VaultChangeEvent);
    saved({ vaultId: 'other', path: 'b.md', content: NOTE });
    await settle();
  };
    changed({ kind: 'refresh', vaultId: 'mine' } as VaultChangeEvent);
    await announceOther();
    const tasks = (await handlers.get('list')!()) as TaskRecord[];
    expect(tasks.map((task) => task.vaultId)).toEqual(['mine']);
  });
});
