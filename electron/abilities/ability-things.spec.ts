import { describe, expect, it } from 'vitest';
import type { AbilityChats, AbilityThings } from '../../shared/plugin-api';
import { abilityHost, things } from './ability-double.spec-support';

const REQUEST = { workspaceId: 'w1', vaultIds: ['v1'], mayReadPrivate: true, signal: new AbortController().signal };

/** The plugin that keeps the chats, with what waits in them. */
function chatsOf(waits: Record<string, readonly string[]>) {
  const opened: unknown[][] = [];
  const listeners = new Set<() => void>();
  const chats: AbilityChats = {
    open: (...args) => void opened.push(args),
    openDay: (windowId) => void opened.push(['day', windowId]),
    waiting: async (ability) => waits[ability] ?? [],
    onWaiting: (changed) => (listeners.add(changed), () => void listeners.delete(changed)),
  };
  return { chats, opened, listeners, tell: () => listeners.forEach((one) => one()) };
}

describe('a thing of an ability', () => {
  it('is found by the tab that shows it, whatever another plugin throws', () => {
    const { host, log } = abilityHost();
    host.register('broken', { id: 'broken', name: 'Broken', ...things({ ofTab: () => { throw new Error('no'); } }) });
    host.register('demo', { id: 'demo', name: 'Demo', ...things({ ofTab: (key, vaultId) => (key === 'demo://1' || (key === 'a.md' && vaultId === 'v1') ? '1' : null) }) });
    expect([host.thingOfTab('a.md', 'v1'), host.thingOfTab('a.md', 'v2')]).toEqual([{ ability: 'demo', id: '1' }, null]);
    expect([host.thingOfTab('demo://1'), host.thingOfTab('demo://2')]).toEqual([{ ability: 'demo', id: '1' }, null]);
    expect(log[0]).toContain('"broken"');
  });

  it('is read for its row only as long as a text is, and until the plugin goes', async () => {
    const { host, register, log } = abilityHost({ stateLimitMs: 20 });
    const off = register(things({ read: () => new Promise(() => undefined) }));
    expect(await host.thing('demo', '1')).toBeNull();
    expect(log.join()).toContain('nothing within 20 ms');
    off();
    const late = abilityHost();
    const gone = late.register(things({ read: () => new Promise(() => undefined) }));
    const read = late.host.thing('demo', '1');
    gone();
    expect(await read).toBeNull();
    late.register(things({ read: () => { throw new Error('no'); } }));
    expect(await late.host.thing('demo', '1')).toBeNull();
  }, 1_000);

  it('is told about, as things stand is, in no more than one answer of a tool may hold', async () => {
    const { host, register } = abilityHost();
    register({ ...things({ tell: async () => 'x'.repeat(5_000_000) }), state: async () => ({ text: 'y'.repeat(30_000), files: [] }) });
    for (const text of [(await host.told('demo', '1', REQUEST))!.text!, (await host.states(REQUEST))[0]!.text!]) {
      expect(text.length).toBeLessThanOrEqual(20_000);
      expect(text).toMatch(/cut after \d+ of \d+ characters/);
    }
  });

  it('is told about under the rules for the answer of a tool, and by its name where nothing is said', async () => {
    const { host, register } = abilityHost({ stateLimitMs: 20 });
    const file = (path: string) => async () => ({ text: 'Two steps.', files: [{ vaultId: 'v1', path }] });
    const told = async (tell: AbilityThings['tell'], mayReadPrivate = true) => {
      const off = register(things(tell === undefined ? {} : { tell }));
      const said = await host.told('demo', '1', { ...REQUEST, mayReadPrivate });
      off();
      return said;
    };
    const plain = { ability: 'Demo', private: false, foreign: [] };
    expect(await told(async (id) => `About ${id}.`)).toEqual({ ...plain, text: 'About 1.' });
    expect(await told(file('mails/a.md'))).toEqual({ ...plain, text: 'Two steps.', foreign: ['Mails'] });
    expect(await told(file('private/a.md'))).toEqual({ ...plain, text: 'Two steps.', private: true });
    expect(await told(file('private/a.md'), false)).toEqual({ ...plain, text: 'Error: that folder is closed.', closed: true });
    expect(await told(undefined)).toEqual({ ...plain, text: '' });
    expect(await told(async () => null)).toEqual({ ...plain, text: '' });
    expect(await told(async () => ' \n')).toEqual({ ...plain, text: '' });
    expect(await told(() => new Promise(() => undefined))).toEqual({ ...plain, text: null });
    expect(await told(() => new Promise(() => undefined), false)).toEqual({ ...plain, text: null, closed: true });
    expect(await told(async () => Promise.reject(new Error('no')), false)).toEqual({ ...plain, text: null, closed: true });
    expect(await told(undefined, false)).toEqual({ ...plain, text: '' });
    expect(await host.told('demo', '1', REQUEST)).toBeNull();
  });
});

describe('the chats of the things', () => {
  it('are opened by the plugin that has the ability, and only while somebody keeps them', () => {
    const { host, register } = abilityHost();
    const { chats, opened } = chatsOf({});
    register(things({}));
    const open = (plugin: string, ability = 'demo'): boolean => host.openChat(plugin, { ability, id: '1' }, 7);
    expect(open('demo')).toBe(false);
    host.holdChats('demo', chats);
    expect(open('demo')).toBe(false);
    const off = host.holdChats('assistant', chats);
    expect([open('demo'), open('other'), open('demo', 'demo.gone')]).toEqual([true, false, false]);
    expect(opened).toEqual([['demo', '1', 7]]);
    expect(host.openDay(7)).toBe(true);
    expect(opened.at(-1)).toEqual(['day', 7]);
    off();
    expect([open('demo'), host.openDay(7)]).toEqual([false, false]);
  });

  it('tell the plugin the whole list of what waits, once for each change, and nothing where nobody keeps chats', async () => {
    const { host, register } = abilityHost();
    const got: (readonly string[])[] = [];
    register(things({ waiting: (ids) => void got.push(ids) }));
    await host.idle();
    expect(got).toEqual([]);
    const waits: Record<string, readonly string[]> = { demo: ['2', '1', '2'] };
    const { chats, tell, listeners } = chatsOf(waits);
    const off = host.holdChats('assistant', chats);
    await host.idle();
    tell();
    await host.idle();
    waits['demo'] = [];
    tell();
    await host.idle();
    waits['demo'] = ['3'];
    tell();
    await host.idle();
    off();
    await host.idle();
    expect([got, listeners.size]).toEqual([[['1', '2'], [], ['3'], []], 0]);
  });

  it('are told to an ability that comes later, and again after a plugin threw', async () => {
    const { host, register, log } = abilityHost();
    const { chats, tell } = chatsOf({ demo: ['1'] });
    host.holdChats('assistant', chats);
    await host.idle();
    const got: (readonly string[])[] = [];
    let broken = true;
    register(things({ waiting: (ids) => { if (broken) { throw new Error('not yet'); } got.push(ids); } }));
    await host.idle();
    expect(log.join()).toContain('not yet');
    broken = false;
    tell();
    await host.idle();
    expect(got).toEqual([['1']]);
  });
});
