import { describe, expect, it } from 'vitest';
import type { MainPluginContext, VaultChangeEvent, TaskQueryProvider } from '../../../shared/plugin-api';
import plugin from './index';

const NOTE = '## Plan #home\n- [ ] alpha [[target]]\n';

/** The plugin over one vault whose first round waits for `open`, or cannot list it. */
async function activate(listable = true) {
  const handlers = new Map<string, (payload?: unknown) => unknown>();
  const registered: unknown[] = [];
  const pushes: string[] = [];
  let changed: (event: VaultChangeEvent) => void = () => undefined;
  let open: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => (open = resolve));
  const ctx = {
    appConfig: { get: () => ({ templates: { dir: 'templates', promptsDir: 'prompts' }, vault: { linkFallbackVaults: [] } }) },
    config: { get: async () => undefined },
    save: { onNoteSaved: (hook: unknown) => registered.push(hook) },
    ipc: {
      handle: (method: string, handler: (payload?: unknown) => unknown) => handlers.set(method, handler),
      emit: (name: string) => pushes.push(name),
    },
    log: () => undefined,
    search: {
      registerSectionSearch: (provider: unknown) => registered.push(provider),
      notifyChanged: () => pushes.push('changed'),
    },
    guides: { register: () => () => undefined },
    tasks: { registerTaskQuery: (provider: unknown) => registered.push(provider) },
    vault: {
      onChanged: (hook: unknown) => (changed = hook as (event: VaultChangeEvent) => void),
      listVaults: async () => [{ id: 'mine', name: 'Mine', active: true }],
      read: async () => NOTE,
      sweepNotes: async (request: { wants(path: string, stamp: unknown): boolean; take(note: unknown): void; gaps?(gaps: object): void }) => {
        await gate;
        if (!listable) {
          throw new Error('not listable');
        }
        request.gaps?.({ unread: [], ignoresSome: false, isIgnored: (path: string) => path.startsWith('out/') });
        const stamp = { mtimeMs: 1, size: 1 };
        for (const [path, content] of [['a.md', NOTE], ['target.md', 'x']]) {
          if (request.wants(path!, stamp)) {
            request.take({ path, content, stamp });
          }
        }
        return ['a.md', 'target.md'];
      },
    },
  } as unknown as MainPluginContext;
  await plugin.activate(ctx);
  const emit = (event: VaultChangeEvent): void => changed(event);
  return { handlers, registered, pushes, open, emit };
}

const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

describe('the task index before its first round', () => {
  it('lets a model wait for the round and then lists the task', async () => {
    const { registered, open } = await activate();
    const provider = registered[0] as TaskQueryProvider;
    const waited = provider.whenIndexed!();
    open();
    expect(await waited).toEqual([]);
    expect(await provider.query()).toHaveLength(1);
  });

  it('names a vault it cannot index', async () => {
    const { registered, open } = await activate(false);
    open();
    expect(await (registered[0] as TaskQueryProvider).whenIndexed!('mine')).toEqual(['mine']);
  });

  it('tells the panel it is building and pushes once the round is through', async () => {
    const { handlers, pushes, open } = await activate();
    expect(await handlers.get('index-state')!()).toEqual({ building: true, unread: {} });
    open();
    await settle();
    await settle();
    expect(pushes).toContain('index-updated');
    expect(await handlers.get('index-state')!()).toEqual({ building: false, unread: {} });
  });
});

describe('the order of one note\'s events', () => {
  it('leaves a note deleted right after its save out of the index', async () => {
    const { handlers, registered, open, emit } = await activate();
    void handlers;
    emit({ kind: 'refresh' });
    open();
    await settle();
    await settle();
    const saved = registered.find((entry) => typeof entry === 'function') as (event: { vaultId: string; path: string; content: string }) => void;
    saved({ vaultId: 'mine', path: 'b.md', content: NOTE });
    emit({ kind: 'delete', vaultId: 'mine', path: 'b.md' });
    await settle();
    expect((await (registered[0] as TaskQueryProvider).query()).map((task) => task.path)).not.toContain('b.md');
  });
});

describe('the open notes git ignores', () => {
  it('are told apart by vault and path once the round is through', async () => {
    const { handlers, open, emit } = await activate();
    emit({ kind: 'refresh' });
    open();
    await settle();
    await settle();
    const notes = [{ vaultId: 'mine', path: 'out/a.md' }, { vaultId: 'other', path: 'out/a.md' }, { vaultId: 'mine', path: 'a.md' }];
    expect(await handlers.get('ignored-notes')!({ notes })).toEqual([notes[0]]);
  });
});
