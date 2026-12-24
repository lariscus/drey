import { describe, expect, it } from 'vitest';
import type { MainPluginContext, VaultChangeEvent, SectionSearchProvider } from '../../../shared/plugin-api';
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

describe('the tag index before its first round', () => {
  it('lets a model wait for the round and then finds the section', async () => {
    const { registered, open } = await activate();
    const provider = registered.at(-1) as SectionSearchProvider;
    let done = false;
    const waited = provider.whenIndexed!({ kind: 'all' }).then((failed) => ((done = true), failed));
    await settle();
    expect(done).toBe(false);
    open();
    expect(await waited).toEqual([]);
    expect(await provider.search({ tags: ['home'], text: '' })).toHaveLength(1);
  });

  it('names a vault it cannot index', async () => {
    const { registered, open } = await activate(false);
    open();
    expect(await (registered.at(-1) as SectionSearchProvider).whenIndexed!()).toEqual(['mine']);
  });

  it('tells the panel it is building, and when it is through', async () => {
    const { handlers, open } = await activate();
    expect(await handlers.get('index-state')!({})).toEqual({ building: true });
    const ready = handlers.get('index-ready')!({}) as Promise<unknown>;
    open();
    await ready;
    expect(await handlers.get('index-state')!({})).toEqual({ building: false });
  });

  it('tells the panel which vault it could not read', async () => {
    const { handlers, open } = await activate(false);
    open();
    await handlers.get('index-ready')!({});
    expect(await handlers.get('index-state')!({})).toEqual({ building: false, unread: ['Mine'] });
  });
});

describe('the tag list of Settings', () => {
  it('waits for the round, so a rename covers every vault', async () => {
    const { handlers, open } = await activate();
    let reply: unknown;
    void (handlers.get('tag-list')!({}) as Promise<unknown>).then((value) => (reply = value));
    await settle();
    expect(reply).toBeUndefined();
    open();
    await settle();
    await settle();
    expect(reply).toMatchObject({ tags: { mine: [{ tag: 'home', count: 1 }] }, unread: [] });
  });

  it('names a vault it could not read', async () => {
    const { handlers, open } = await activate(false);
    open();
    expect(await handlers.get('tag-list')!({})).toMatchObject({ unread: ['Mine'] });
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
    const saved = registered[0] as (event: { vaultId: string; path: string; content: string }) => void;
    saved({ vaultId: 'mine', path: 'b.md', content: NOTE });
    emit({ kind: 'delete', vaultId: 'mine', path: 'b.md' });
    await settle();
    expect((await (registered.at(-1) as SectionSearchProvider).search({ tags: [], text: 'alpha' })).map((hit) => hit.path)).not.toContain('b.md');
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
