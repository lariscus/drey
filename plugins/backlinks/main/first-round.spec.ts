import { describe, expect, it } from 'vitest';
import type { MainPluginContext, VaultChangeEvent } from '../../../shared/plugin-api';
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
      onChanged: (hook: unknown) => (registered.push(hook), (changed = hook as (event: VaultChangeEvent) => void)),
      listVaults: async () => [{ id: 'mine', name: 'Mine', active: true }],
      read: async () => NOTE,
      sweepNotes: async (request: { wants(path: string, stamp: unknown): boolean; take(note: unknown): void }) => {
        await gate;
        if (!listable) {
          throw new Error('not listable');
        }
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

type Reply = { rows: { path: string }[]; building?: boolean };

describe('the link index before its first round', () => {
  const ask = (handlers: Map<string, (payload?: unknown) => unknown>): Promise<Reply> =>
    handlers.get('backlinks')!({ path: 'target.md', vaultId: 'mine' }) as Promise<Reply>;

  it('says the rows are not all there and pushes once the round is through', async () => {
    const { handlers, pushes, open } = await activate();
    expect((await ask(handlers)).building).toBe(true);
    open();
    await settle();
    await settle();
    expect(pushes).toContain('links-updated');
    const reply = await ask(handlers);
    expect(reply.building).toBeUndefined();
    expect(reply.rows.map((row) => row.path)).toEqual(['a.md']);
  });

  it('names a vault that cannot be listed instead of answering "no backlinks"', async () => {
    const { handlers, pushes, open } = await activate(false);
    await ask(handlers);
    open();
    await settle();
    await settle();
    expect(pushes).toContain('links-updated');
    expect(await ask(handlers)).toEqual({ rows: [], unread: ['Mine'] });
  });

  it('shows no saved draft as a backlink', async () => {
    const { handlers, registered, open } = await activate();
    (registered[1] as (event: VaultChangeEvent) => void)({ kind: 'refresh' });
    open();
    await settle();
    await settle();
    const saved = registered[0] as (event: { vaultId: string; path: string; content: string }) => void;
    saved({ vaultId: 'mine', path: '.drafts/unnamed-1.md', content: NOTE });
    await settle();
    expect((await ask(handlers)).rows.map((row) => row.path)).toEqual(['a.md']);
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
    expect(((await handlers.get('backlinks')!({ path: 'target.md', vaultId: 'mine' })) as { rows: { path: string }[] }).rows.map((row) => row.path)).not.toContain('b.md');
  });
});
