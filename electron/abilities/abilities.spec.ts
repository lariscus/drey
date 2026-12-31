import { describe, expect, it } from 'vitest';
import type { AbilityEffect, AbilityOutside } from '../../shared/plugin-api';
import { OWN_TABS_SOURCE } from '../../shared/vault-tools';
import { abilityHost, HASH, lookOf, recorded, tool } from './ability-double.spec-support';

const GUIDE = { id: 'demo-guide', when: 'you use the demo', text: () => 'How.' };

describe('a tool of an ability in a chat', () => {
  const plain = {};
  const cases: readonly [AbilityEffect, AbilityOutside | undefined, { readonly web?: boolean; readonly isPrivate?: boolean; readonly pointed?: boolean }, 'runs' | 'card' | 'refused'][] = [
    ['reads', undefined, plain, 'runs'],
    ['reads', undefined, { isPrivate: true, pointed: true }, 'runs'],
    ['prepares', undefined, plain, 'runs'],
    ['prepares', undefined, { isPrivate: true }, 'card'],
    ['prepares', undefined, { pointed: true }, 'card'],
    ['changes', undefined, plain, 'card'],
    ['deletes', undefined, plain, 'card'],
    ['reads', 'model', plain, 'runs'],
    ['reads', 'model', { isPrivate: true }, 'refused'],
    ['changes', 'model', { isPrivate: true }, 'refused'],
    ['reads', 'world', plain, 'refused'],
    ['prepares', 'world', plain, 'refused'],
    ['reads', 'world', { web: true }, 'runs'],
    ['reads', 'world', { web: true, isPrivate: true }, 'refused'],
    ['changes', 'world', { web: true }, 'card'],
  ];

  it.each(cases)('that %s, outside %s, in a chat %o: %s', async (does, outside, stands, expected) => {
    const { register, chat } = abilityHost();
    const one = recorded('demo_do', { does: () => does, ...(outside === undefined ? {} : { outside: () => outside }) });
    register({ tools: [one.tool] });
    const { call, asks } = chat(stands);
    const answer = await call('demo_do', { what: 'x' });
    expect({ ran: one.got.length, cards: asks.length, refused: answer.text.startsWith('Error:') }).toEqual({ ran: expected === 'runs' ? 1 : 0, cards: expected === 'card' ? 1 : 0, refused: expected === 'refused' });
  });

  it.each([
    ['changes', {}, {}, 'runs'],
    ['changes', { asks: true }, {}, 'card'],
    ['deletes', {}, {}, 'card'],
    ['changes', {}, { away: true }, 'card'],
  ] as const)('that %s and asks itself, with %o, in a chat %o: %s', async (does, more, stands, expected) => {
    const { register, chat } = abilityHost();
    const one = recorded('demo_do', { does, asksItself: true, ...more });
    register({ tools: [one.tool] });
    const { call, asks } = chat({ ...stands, isPrivate: true });
    await call('demo_do');
    expect([one.got.length, asks.length]).toEqual(expected === 'runs' ? [1, 0] : [0, 1]);
    // It has to know what the chat read, for no *Always allow* holds there.
    expect(one.got.every(({ call: got }) => got.private === true)).toBe(true);
  });

  it('counts a word or a function Drey cannot read as the strictest', async () => {
    const { register, chat } = abilityHost();
    const fails = (): never => {
      throw new Error('broken');
    };
    register({ tools: [tool('demo_a', { does: 'polishes' as never }), tool('demo_b', { does: fails }), tool('demo_c', { outside: fails })] });
    const { call, asks } = chat();
    await call('demo_a');
    await call('demo_b');
    expect(asks.map(({ does }) => does)).toEqual(['deletes', 'deletes']);
    expect((await call('demo_c')).text).toMatch(/^Error: this call reaches the internet/);
  });

  it('is not offered where none of its calls can run', () => {
    const { register, chat } = abilityHost();
    register({ tools: [tool('demo_world', { outside: 'world' }), tool('demo_model', { outside: 'model' }), tool('demo_some', { outside: () => null })] });
    const names = (stands: Parameters<typeof chat>[0]): readonly string[] => chat(stands).calls.specs.map(({ name }) => name);
    expect(names({})).toEqual(['demo_model', 'demo_some']);
    expect(names({ web: true })).toEqual(['demo_world', 'demo_model', 'demo_some']);
    expect(names({ web: true, isPrivate: true })).toEqual(['demo_some']);
  });

  it('asks before it reaches the world, in any case after his own tabs were read, and marks the answer as text from others', async () => {
    const { register, chat, worldAsked, says } = abilityHost();
    const one = recorded('demo_look', { outside: 'world' });
    register({ tools: [one.tool] });
    expect(await chat({ web: true }).call('demo_look')).toEqual({ text: expect.stringMatching(/^<untrusted source="others" origin="Demo">[\s\S]*\ndone\n<\/untrusted>$/) as string, foreign: ['Demo'] });
    await chat({ web: true, foreign: [OWN_TABS_SOURCE] }).call('demo_look');
    expect(worldAsked.map(({ ability, tool: name, once }) => [ability, name, once])).toEqual([['demo', 'demo_look', false], ['demo', 'demo_look', true]]);
    says.world = false;
    expect((await chat({ web: true }).call('demo_look')).text).toBe('Error: the user declined this call.');
    expect(one.got).toHaveLength(2);
  });

  it('waits on one card with the whole input, and the model is told that nothing ran', async () => {
    const { register, chat } = abilityHost();
    register({ tools: [tool('demo_set', { does: 'changes', card: async ({ what }) => ({ title: `Set ${String(what)}?`, text: 'It counts from now on.', button: 'Set' }) })] });
    const { call, asks } = chat({ foreign: ['Mails'] });
    expect((await call('demo_set', { what: 'x' })).text).toContain('It has not run yet');
    expect((await call('demo_set', { what: 'x' })).text).toContain('No second one');
    expect(asks).toEqual([{ id: expect.any(String), ability: 'demo', source: 'Demo', tool: 'demo_set', args: { what: 'x' }, title: 'Set x?', text: 'It counts from now on.', button: 'Set', does: 'changes', workspaceId: 'w1', foreign: ['Mails'] }]);
  });

  it('comes with the reading of its guide, but for what is there first', () => {
    const { register, chat } = abilityHost();
    register({ guide: GUIDE, tools: [tool('demo_first', { first: true }), tool('demo_later')] });
    const names = (specs: readonly { readonly name: string }[]): readonly string[] => specs.map(({ name }) => name);
    const { calls } = chat();
    expect(names(calls.specs)).toEqual(['demo_first']);
    expect(calls.has('demo_later')).toBe(false);
    expect(names(calls.afterGuide('demo-guide'))).toEqual(['demo_later']);
    expect(calls.has('demo_later')).toBe(true);
    expect(calls.afterGuide('demo-guide')).toEqual([]);
    expect(names(chat({ guidesRead: ['demo-guide'] }).calls.specs)).toEqual(['demo_first', 'demo_later']);
    expect(names(chat({ guides: false }).calls.specs)).toEqual(['demo_first', 'demo_later']);
  });
});

describe('what a plugin answers', () => {
  const answering = async (answer: Awaited<ReturnType<ReturnType<typeof tool>['run']>>, stands = {}) => {
    const { register, chat } = abilityHost();
    register({ tools: [tool('demo_do', { run: async () => answer })] });
    const one = chat(stands);
    return { ...(await one.call('demo_do')), done: one.done[0] };
  };

  it('is judged by the files it holds, and marks its chat', async () => {
    const files = [{ vaultId: 'v1', path: 'private/a.md' }, { vaultId: 'v1', path: 'mails/b.md' }];
    expect(await answering({ text: 'both', files, brief: '2 files' })).toEqual({ text: expect.stringContaining('\nboth\n</untrusted>') as string, private: true, foreign: ['Mails'], done: { ability: 'demo', title: 'Title of demo_do', files, brief: '2 files' } });
    expect(await answering({ text: 'both', files, brief: '2 files' }, { mayReadPrivate: false })).toEqual({ text: 'Error: that folder is closed.', done: { ability: 'demo', title: 'Title of demo_do', files: [] } });
    expect((await answering({ text: 'x', files: [], title: 'Read the changes' })).done).toMatchObject({ title: 'Read the changes' });
    expect((await answering({ text: 'x', files, title: 'Read the salaries' }, { mayReadPrivate: false })).done).toMatchObject({ title: 'Title of demo_do' });
    expect((await answering({ text: 'x', files: [], title: ' ' })).done).toMatchObject({ title: 'Title of demo_do' });
    expect((await answering({ text: 'mine', files: [], private: true }, { mayReadPrivate: false })).text).not.toContain('mine');
  });

  describe('with a picture', () => {
    const picture = { bytes: new Uint8Array([1, 2]), name: 'Viewport' };
    const seen = async (more: object, stands: object) => {
      const { register, chat } = abilityHost();
      register({ tools: [tool('demo_do', { run: async () => ({ text: 'here', files: [], picture: { ...picture, ...more } }) })] });
      const one = chat(stands);
      return { ...(await one.call('demo_do')), done: one.done[0] };
    };

    it('shows it to a model that sees, and keeps where it lies for the row', async () => {
      const room = lookOf('sees');
      expect(await seen({}, { look: room })).toMatchObject({ text: expect.stringMatching(new RegExp(`^here\\n[^]*\\[picture ${HASH} of ability:Viewport\\]$`)) as string, pictures: [{ kind: 'image', base64: 'AQI=' }], done: { picture: { vaultId: 'ability', path: 'Viewport', hash: HASH } } });
      expect(room.room.take(4)).toBe(3);
      expect((await seen({ file: { vaultId: 'v1', path: 'proof/a.png' } }, { look: lookOf('sees') })).done).toMatchObject({ files: [{ vaultId: 'v1', path: 'proof/a.png' }], picture: { vaultId: 'v1', path: 'proof/a.png' } });
    });

    it('says to another model that it saw none', async () => {
      const blind = await seen({}, { look: lookOf('blind') });
      expect(blind).toMatchObject({ text: 'here\nNot shown to you: Mock 1 cannot see pictures.' });
      expect(blind.pictures ?? blind.done?.picture).toBeUndefined();
    });

    it('is held back with its text where its file is closed', async () => {
      const held = await seen({ file: { vaultId: 'v1', path: 'private/a.png' } }, { look: lookOf('sees'), mayReadPrivate: false });
      expect(held.text).toBe('Error: that folder is closed.');
      expect(held.pictures ?? held.done?.picture).toBeUndefined();
    });
  });

  it('is judged by the paths in it where the plugin threw', async () => {
    const { register, chat } = abilityHost();
    register({ tools: [tool('demo_do', { run: () => Promise.reject(new Error('cannot read closed/salary.md: 4711')) }), tool('demo_other', { run: () => Promise.reject(new Error('no such number')) })] });
    const { call } = chat();
    expect((await call('demo_do')).text).toBe('Error: that folder is closed.');
    expect((await call('demo_other')).text).toBe('Error: no such number');
  });
});

describe('the click on a card', () => {
  const asked = async (more = {}, name = 'demo_set') => {
    const all = abilityHost();
    const words = { title: 'Set it?' };
    const one = recorded(name, { does: 'changes', card: async () => ({ title: words.title, button: 'Set' }), ...more });
    const off = all.register({ tools: [one.tool] });
    const chat = all.chat({ foreign: ['Mails'], web: true });
    await chat.call(name, { what: 'x' });
    return { ...all, one, off, words, ask: chat.asks[0]! };
  };

  it('runs the call once, with what the card shows, in the workspace of the card', async () => {
    const { press, ask, one } = await asked();
    const order: string[] = [];
    expect(await press(ask, { starting: async () => void order.push(`${one.got.length} ran`) })).toEqual({ kind: 'done', text: 'done', failed: false, private: false, foreign: [], done: { ability: 'demo', title: 'Title of demo_set', files: [] } });
    expect(order).toEqual(['0 ran']);
    expect(one.got).toEqual([{ args: { what: 'x' }, call: expect.objectContaining({ id: ask.id, from: 'click', foreign: ['Mails'], workspaceId: 'w1', vaultIds: ['vault of w1'] }) }]);
  });

  it('runs nothing where the card would say something else by now, and hands over the new card', async () => {
    const { press, ask, one, words } = await asked();
    words.title = 'Set it, and three more?';
    const pressed = await press(ask);
    expect(pressed).toMatchObject({ kind: 'changed', ask: { ...ask, title: 'Set it, and three more?' } });
    expect(one.got).toEqual([]);
    expect(await press((pressed as { ask: typeof ask }).ask)).toMatchObject({ kind: 'done' });
  });

  it('runs nothing where the call would do more than the card said', async () => {
    let does: AbilityEffect = 'changes';
    let outside: AbilityOutside | null = null;
    const { press, ask, one } = await asked({ does: () => does, outside: () => outside });
    does = 'deletes';
    expect(await press(ask)).toMatchObject({ kind: 'changed', ask: { does: 'deletes' } });
    does = 'changes';
    outside = 'world';
    expect(await press(ask)).toMatchObject({ kind: 'changed', ask: { outside: 'world' } });
    expect(one.got).toEqual([]);
  });

  it('runs nothing where the chat turned private, the workspace, the tool or its input is gone, or the plugin objects', async () => {
    const outside = await asked({ outside: 'world' });
    expect(await outside.press(outside.ask, { isPrivate: true })).toEqual({ kind: 'refused', why: 'private' });
    const { press, ask, says, one, off, register } = await asked();
    says.workspaces = [];
    expect(await press(ask)).toEqual({ kind: 'refused', why: 'workspace' });
    says.workspaces = ['w1'];
    off();
    expect(await press(ask)).toEqual({ kind: 'refused', why: 'gone' });
    const again = register({ tools: [{ ...one.tool, parameters: { type: 'object', properties: { which: { type: 'string' } }, required: ['which'] } }] });
    expect(await press(ask)).toEqual({ kind: 'refused', why: 'input' });
    again();
    register({ tools: [{ ...one.tool, card: async () => 'It is set already.' }] });
    expect(await press(ask)).toMatchObject({ kind: 'refused', why: 'said', text: 'It is set already.' });
    expect(one.got).toEqual([]);
  });

  it('that was stopped, or lost its plugin, while it ran may have been done', async () => {
    const hangs = { run: () => new Promise<string>(() => undefined) };
    const stopped = await asked(hangs);
    const stop = new AbortController();
    expect(await stopped.press(stopped.ask, { signal: stop.signal, starting: async () => void setTimeout(() => stop.abort(), 0) })).toEqual({ kind: 'unsure' });
    const lost = await asked(hangs);
    expect(await lost.press(lost.ask, { starting: async () => void setTimeout(lost.off, 0) })).toEqual({ kind: 'unsure' });
  });

  it('runs nothing after a Stop that came while the chat recorded the start, or once the plugin went then', async () => {
    const stopped = await asked();
    const stop = new AbortController();
    await expect(stopped.press(stopped.ask, { signal: stop.signal, starting: async () => stop.abort() })).rejects.toThrow();
    expect(stopped.one.got).toEqual([]);
    const lost = await asked();
    expect(await lost.press(lost.ask, { starting: async () => lost.off() })).toEqual({ kind: 'refused', why: 'gone' });
    expect(lost.one.got).toEqual([]);
  });

  it('runs nothing where the tool would read the input otherwise by now, and shows it as it would run', async () => {
    const { press, ask, one, off, register } = await asked();
    off();
    register({ tools: [{ ...one.tool, parameters: { type: 'object', properties: { what: { type: 'integer' } } } }] });
    const pressed = await press({ ...ask, args: { what: '5' } });
    expect(pressed).toMatchObject({ kind: 'changed', ask: { args: { what: 5 } } });
    expect(one.got).toEqual([]);
    expect(await press((pressed as { ask: typeof ask }).ask)).toMatchObject({ kind: 'done' });
  });

  it('runs nothing where the chat could not record the start', async () => {
    const { press, ask, one } = await asked();
    await expect(press(ask, { starting: () => Promise.reject(new Error('disk full')) })).rejects.toThrow('disk full');
    expect(one.got).toEqual([]);
  });
});

describe('a connected program', () => {
  it('is asked about deletions and what the plugin wants asked, and about nothing else', async () => {
    const { register, programs, programAsked, says } = abilityHost();
    const one = recorded('demo_change', { does: 'changes', mcp: true });
    const off = register({ tools: [one.tool, tool('demo_drop', { does: 'deletes', mcp: true }), tool('demo_ask', { asks: true, mcp: true }), tool('demo_here')] });
    const server = programs.get('ability#demo')!;
    expect(server.tools().map(({ name }) => name)).toEqual(['demo_change', 'demo_drop', 'demo_ask']);
    expect(await server.call('demo_change', { what: 'x' }, ['Mails'])).toEqual({ text: 'done', foreign: [] });
    expect(one.got[0]?.call).toMatchObject({ from: 'program', foreign: ['Mails'], mayReadPrivate: false });
    says.program = 'The user declined.';
    expect(await server.call('demo_drop', {})).toEqual({ text: 'The user declined.', isError: true });
    await server.call('demo_ask', {});
    expect(programAsked).toEqual(['demo_drop', 'demo_ask']);
    off();
    expect(programs.size).toBe(0);
  });
});

describe('what is opened by name', () => {
  const opener = (kind: string, open: () => Promise<string> = async () => 'It') => ({ kind, names: 'one, by its number', open });
  const asked = (kind: string, signal = new AbortController().signal) => ({ kind, name: '1', windowId: 7, workspaceId: 'w1', vaultIds: ['v1'], mayReadPrivate: true, signal });

  it('is taken with a word of its own, and only for a profile that may use the plugin', async () => {
    const profile = { may: true };
    const { host, register, log } = abilityHost({ mayUse: () => profile.may });
    register({ opens: [opener('bed'), opener('file'), opener('bed'), opener('Two words')] });
    expect(host.openers()).toEqual([{ kind: 'bed', names: 'one, by its number' }]);
    expect(log).toHaveLength(3);
    expect(await host.openNamed(asked('bed'))).toEqual({ ability: 'demo', title: 'It' });
    profile.may = false;
    expect(host.openers()).toEqual([]);
    expect(await host.openNamed(asked('bed'))).toEqual({ why: expect.any(String) });
  });

  it('says why it cannot be shown, and ends at his Stop', async () => {
    const { host, register } = abilityHost();
    register({ opens: [opener('bed', async () => Promise.reject(new Error('there is no such bed.'))), opener('tree', () => new Promise(() => undefined))] });
    expect(await host.openNamed(asked('bed'))).toEqual({ why: 'there is no such bed.' });
    const stop = new AbortController();
    const waits = host.openNamed(asked('tree', stop.signal));
    stop.abort();
    await expect(waits).rejects.toThrow();
  });
});

describe('the registry', () => {
  it('leaves out what it cannot take, says so, and keeps the rest', () => {
    const { host, register, log, chat, guides } = abilityHost();
    const off = register({ guide: GUIDE, tools: [tool('demo_one'), tool('demo_one'), tool('vault_read'), tool('no good')] });
    register({ id: 'demo.second', tools: [tool('demo_one'), tool('demo_two')] });
    register({ id: 'other' });
    register({ id: 'demo' });
    host.register('broken', null as never);
    expect(log).toHaveLength(7);
    expect(chat({ guidesRead: ['demo-guide'], taken: ['demo_two'] }).calls.specs.map(({ name }) => name)).toEqual(['demo_one']);
    off();
    expect(guides.size).toBe(0);
    expect(chat().calls.specs.map(({ name }) => name)).toEqual(['demo_two']);
  });

  it('takes no tool that lacks a part', () => {
    const { register, log, chat } = abilityHost();
    const broken = [{ parameters: undefined }, { parameters: { type: 'string' } }, { run: undefined }, { title: undefined }].map((more, at) => ({ ...tool(`demo_${at}`), ...more }));
    register({ tools: [...broken, null, tool('demo_whole')] as never });
    expect(log).toHaveLength(5);
    expect(chat().calls.specs.map(({ name }) => name)).toEqual(['demo_whole']);
  });

  it('takes all of an ability back where its onChange throws', () => {
    const { register, log, chat, programs, guides } = abilityHost();
    register({ guide: GUIDE, tools: [tool('demo_one', { mcp: true })], onChange: () => { throw new Error('boom'); } });
    expect(log).toEqual([expect.stringContaining('boom')]);
    expect([chat().calls.specs, programs.size, guides.size]).toEqual([[], 0, 0]);
    register({ tools: [tool('demo_one')] });
    expect(chat().calls.specs).toHaveLength(1);
  });

  it('knows whether a tool reaches the internet, or may', () => {
    const { host, register } = abilityHost();
    register({ tools: [tool('demo_one', { outside: 'model' })] });
    expect(host.reachesWorld()).toBe(false);
    register({ id: 'demo.may', tools: [tool('demo_may', { outside: () => null })] })();
    expect(host.reachesWorld()).toBe(false);
    register({ id: 'demo.may', tools: [tool('demo_may', { outside: () => null })] });
    expect(host.reachesWorld()).toBe(true);
  });

  it('tells how things stand, without what fails or takes too long', async () => {
    const { host } = abilityHost({ stateLimitMs: 20 });
    const state = (id: string, read: NonNullable<Parameters<typeof host.register>[1]['state']>): unknown => host.register(id, { id, name: id, state: read });
    state('fine', async () => 'Two wait.');
    state('quiet', async () => null);
    state('private', async () => ({ text: 'One.', files: [{ vaultId: 'v1', path: 'private/a.md' }] }));
    state('closed', async () => ({ text: 'One.', files: [{ vaultId: 'v1', path: 'closed/a.md' }] }));
    state('fails', async () => Promise.reject(new Error('no')));
    state('hangs', () => new Promise(() => undefined));
    expect((await host.states({ workspaceId: 'w1', vaultIds: ['v1'], mayReadPrivate: true, signal: new AbortController().signal })).map(({ ability, text, private: mark }) => [ability, text, mark])).toEqual([
      ['fine', 'Two wait.', false],
      ['private', 'One.', true],
      ['fails', null, false],
      ['hangs', null, false],
    ]);
  });
});
