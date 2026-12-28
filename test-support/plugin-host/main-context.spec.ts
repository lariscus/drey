import { describe, expect, it } from 'vitest';
import type { MainPluginModule } from '../../shared/plugin-api';
import { fakeMainContext } from './main-context';

const plugin: MainPluginModule = {
  async activate(ctx) {
    ctx.ipc.handle('count', async (payload, windowId) => {
      const { path } = payload as { path: string };
      ctx.ipc.emitTo(windowId, 'counting');
      return (await ctx.vault.read(path)).split(/\s+/).length;
    });
    ctx.save.onNoteSaved(() => ctx.ipc.emit('changed', { by: ctx.pluginId }));
    await ctx.config.set('starts', ((await ctx.config.get<number>('starts')) ?? 0) + 1);
    ctx.log('ready');
  },
};

describe('the fake host of a main side', () => {
  it('runs a plugin: its method, its events, its settings, its log', async () => {
    const host = fakeMainContext({ manifest: { id: 'count', name: 'Count', version: '1.0.0', apiVersion: 1 }, vault: { read: () => Promise.resolve('one two three') } });
    await plugin.activate(host.ctx);
    expect(await host.invoke('count', { path: 'a.md' }, 7)).toBe(3);
    const [saved] = host.registered;
    expect(saved.member).toBe('save.onNoteSaved');
    (saved.args[0] as () => void)();
    expect(host.emitted).toEqual([{ event: 'counting', data: undefined, windowId: 7 }, { event: 'changed', data: { by: 'count' } }]);
    expect(host.settings.get('starts')).toBe(1);
    expect(host.logged).toEqual(['ready']);
  });

  it('holds the settings file as another program does: what was not read is not saved over', async () => {
    const { ctx, settings, holdSettings } = fakeMainContext();
    settings.set('list', ['a']);
    holdSettings(true);
    expect(await ctx.config.get('list')).toBeUndefined();
    await expect(ctx.config.set('list', [])).rejects.toThrow('cannot be read right now');
    holdSettings(false);
    await expect(ctx.config.set('list', [])).rejects.toThrow('read it again');
    expect(await ctx.config.get('list')).toEqual(['a']);
    await ctx.config.set('list', ['a', 'b']);
    expect(settings.get('list')).toEqual(['a', 'b']);
  });

  it('takes a registration back with its undo', () => {
    const host = fakeMainContext();
    const undo = host.ctx.vault.onChanged(() => undefined);
    expect(host.registered).toHaveLength(1);
    undo();
    expect(host.registered).toEqual([]);
  });

  it('names a member nobody gave, and a method nobody handles', async () => {
    const { ctx, invoke } = fakeMainContext({ vault: { read: () => Promise.resolve('') } });
    expect(() => ctx.vault.listVaults()).toThrow('the fake host has no vault.listVaults: give it to the fake, { vault: { listVaults: ... } }');
    expect(() => ctx.llm.chat).toThrow('the fake host has no llm.chat');
    await expect(invoke('nothing')).rejects.toThrow('does not handle "nothing"');
  });

  it('can be compared and awaited like a plain object', async () => {
    const { ctx } = fakeMainContext();
    expect(await Promise.resolve(ctx)).toBe(ctx);
    expect(await Promise.resolve(ctx.app)).toBe(ctx.app);
  });
});
