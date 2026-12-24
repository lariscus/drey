import { describe, expect, it, vi } from 'vitest';
import type { RunningServicePart, ServicePart } from '../../../shared/plugin-api/service-part';
import type { ServicePartView } from '../../../shared/plugin-api/service-view';
import { fakePart, limitsOf } from './service-part.fake';
import { ServiceParts } from './service-parts';

const viewOf = (name: string, over: object = {}): ServicePartView => ({
  rows: { [name]: { label: name, detail: 'd', actions: ['restart'], settings: null } },
  blocks: [{ title: 'Block', rows: [{ label: 'a', text: 'b', places: { busy: 1, total: 2, words: '1 of 2' }, percent: 40 }] }],
  menu: [{ id: 'go', label: 'Go', enabled: true }],
  ...over,
});

/** Two parts: `one` shows a proper view, `two` what the spec says. */
async function shown(view: unknown, over: Partial<RunningServicePart> = {}, limitMs = 50) {
  const logged: string[] = [];
  const parts = new ServiceParts({ context: async () => ({}) as never, log: (message) => logged.push(message), limits: limitsOf(limitMs) });
  const answer = typeof view === 'function' ? (view as () => Promise<ServicePartView>) : async () => view as ServicePartView;
  const list: ServicePart[] = [fakePart('one', [], { view: async () => viewOf('one') }), fakePart('two', [], { view: answer, ...over })];
  await parts.start(list);
  return { parts, logged };
}

const circle: { self?: unknown } = { ...viewOf('two') } as object;
circle.self = circle;

describe('what a part shows, taken by the shell', () => {
  it.each<[string, unknown, unknown]>([
    ['null', null, undefined],
    ['a text', 'x', undefined],
    ['an empty object', {}, { rows: {} }],
    ['rows that are null', { rows: null }, { rows: {} }],
    ['a row that is null', { rows: { two: null } }, { rows: {} }],
    ['a row without a label', { rows: { two: { detail: 'd', actions: [], settings: null } } }, { rows: {} }],
    ['a row without actions', { rows: { two: { label: 'T', detail: 'd', settings: null } } }, { rows: { two: { label: 'T', detail: 'd', actions: [], settings: null } } }],
    ['an action nobody knows', { rows: { two: { label: 'T', detail: 'd', actions: ['explode', 'stop', 'stop'], settings: null } } }, { rows: { two: { label: 'T', detail: 'd', actions: ['stop'], settings: null } } }],
    ['a row of another part', { rows: { one: { label: 'Mine', detail: '', actions: [], settings: null } } }, { rows: {} }],
    ['a menu that is no list', { rows: {}, menu: {} }, { rows: {}, menu: [] }],
    ['a menu entry without a label', { rows: {}, menu: [{ id: 'a', enabled: true }, { id: 'b', label: 'B', enabled: true }] }, { rows: {}, menu: [{ id: 'b', label: 'B', enabled: true }] }],
    ['two entries of one id', { rows: {}, menu: [{ id: 'b', label: 'B', enabled: true }, { id: 'b', label: 'C', enabled: true }] }, { rows: {}, menu: [{ id: 'b', label: 'B', enabled: true }] }],
    ['a question without words', { rows: {}, menu: [{ id: 'b', label: 'B', enabled: true, confirm: { message: 'Sure?' } }] }, { rows: {}, menu: [] }],
    ['a block that is null', { rows: {}, blocks: [null, { title: 'T', rows: [null] }] }, { rows: {}, blocks: [{ title: 'T', rows: [] }] }],
    ['more places than can be drawn', { rows: {}, blocks: [{ title: 'T', rows: [{ label: 'a', text: 'b', places: { busy: 1, total: 5e9, words: 'w' } }] }] }, { rows: {}, blocks: [{ title: 'T', rows: [{ label: 'a', text: 'b' }] }] }],
    ['more busy places than there are', { rows: {}, blocks: [{ title: 'T', rows: [{ label: 'a', text: 'b', places: { busy: 5, total: 2, words: 'w' } }] }] }, { rows: {}, blocks: [{ title: 'T', rows: [{ label: 'a', text: 'b', places: { busy: 2, total: 2, words: 'w' } }] }] }],
    ['a bar above its end', { rows: {}, blocks: [{ title: 'T', rows: [{ label: 'a', text: 'b', percent: 900 }] }] }, { rows: {}, blocks: [{ title: 'T', rows: [{ label: 'a', text: 'b', percent: 100 }] }] }],
    ['a count of what waits that is none', { rows: {}, waiting: -1 }, { rows: {} }],
    ['notices that are no list', { rows: {}, notices: 'x' }, { rows: {}, notices: [] }],
    ['a notice without a title', { rows: {}, notices: [{ id: 'a', tag: 't', title: ' ' }, { id: 'b', tag: 't', title: 'B' }] }, { rows: {}, notices: [{ id: 'b', tag: 't', title: 'B' }] }],
    ['two notices of one id', { rows: {}, notices: [{ id: 'a', tag: 't', title: 'A' }, { id: 'a', tag: 't', title: 'B' }] }, { rows: {}, notices: [{ id: 'a', tag: 't', title: 'A' }] }],
    ['a notice whose id is too long', { rows: {}, notices: [{ id: 'x'.repeat(101), tag: 't', title: 'A' }] }, { rows: {}, notices: [] }],
    ['a word to open that is too long, never cut', { rows: {}, notices: [{ id: 'a', tag: 't', title: 'A', open: 'x'.repeat(201) }] }, { rows: {}, notices: [{ id: 'a', tag: 't', title: 'A' }] }],
    ['a number JSON cannot write', { rows: {}, blocks: [{ title: 'T', rows: [{ label: 'a', text: 10n }] }] }, { rows: {}, blocks: [{ title: 'T', rows: [] }] }],
  ])('drops %s, says it once, and keeps the rest and the other part', async (_name, view, taken) => {
    const { parts, logged } = await shown(view);
    for (const _again of [1, 2]) {
      expect(await parts.views()).toEqual({ one: viewOf('one'), ...(taken === undefined ? {} : { two: taken }) });
    }
    expect(logged.filter((line) => line.startsWith('two: '))).toHaveLength(1);
  });

  it('a view that turns in a circle, or whose fields throw, is no danger to the answer', async () => {
    const { parts } = await shown(circle);
    expect(() => JSON.stringify(circle)).toThrow();
    expect(JSON.parse(JSON.stringify(await parts.views()))).toMatchObject({ two: { rows: { two: { label: 'two' } } } });
    const throwing = Object.defineProperty({}, 'rows', { get: () => { throw new Error('boom'); } });
    const other = await shown(throwing);
    expect(Object.keys(await other.parts.views())).toEqual(['one']);
    expect(other.logged).toEqual(['two: view failed: boom']);
  });

  it('takes what waits and what is new, and nothing of a notice that the contract does not name', async () => {
    const notices = [{ id: 'a', tag: 't', title: 'A', body: 'b', open: 'ws/T-1' }];
    const { parts, logged } = await shown({ rows: {}, waiting: 2, notices: [{ ...notices[0], secret: 'x' }] });
    expect((await parts.views())['two']).toEqual({ rows: {}, waiting: 2, notices });
    expect(logged).toEqual([]);
    const many = await shown({ rows: {}, notices: Array.from({ length: 30 }, (_, at) => ({ id: `n${at}`, tag: 't', title: 'A' })) });
    expect((await many.parts.views())['two']!.notices).toHaveLength(20);
  });

  it('cuts lists and texts that are too long', async () => {
    const { parts } = await shown(viewOf('two', { menu: Array.from({ length: 500 }, (_, at) => ({ id: `e${at}`, label: 'x'.repeat(9_000), enabled: true })) }));
    const { menu } = (await parts.views())['two']!;
    expect(menu).toHaveLength(20);
    expect(menu![0]!.label).toBe(`${'x'.repeat(199)}…`);
  });

  it('while a view hangs the last good one stands, at once; it is asked again later, never twice at a time', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const asked = vi.fn<() => Promise<ServicePartView>>().mockResolvedValueOnce(viewOf('two')).mockReturnValueOnce(new Promise(() => undefined)).mockResolvedValue(viewOf('two', { menu: [] }));
      const { parts, logged } = await shown(asked);
      await parts.views();
      for (const _again of [1, 2, 3]) {
        expect((await parts.views())['two']).toEqual(viewOf('two'));
      }
      expect(asked).toHaveBeenCalledTimes(2);
      expect(logged).toEqual(['two: view failed: no answer within 0.05 s']);
      vi.setSystemTime(Date.now() + 61_000);
      expect((await parts.views())['two']!.menu).toEqual([]);
      expect(asked).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a choice of the menu', () => {
  it('goes to its part also when the entry is off by now: what it shows may be behind, the part knows', async () => {
    const choose = vi.fn(async () => ({ ok: false as const, error: 'nothing runs' }));
    const { parts } = await shown({ rows: {}, menu: [{ id: 'end', label: 'End', enabled: false }] }, { choose });
    expect(await parts.choose('two', 'end', false)).toEqual({ ok: false, error: 'nothing runs' });
    expect(choose).toHaveBeenCalledWith('end');
  });

  it('one that asks is done only when it says that the owner was asked; one nobody offers is refused', async () => {
    const choose = vi.fn(async () => ({ ok: true as const }));
    const menu = [
      { id: 'end', label: 'End', enabled: true, confirm: { message: 'End?', button: 'End' } },
      { id: 'when', label: 'When', enabled: true, confirm: { message: 'Change?', button: 'Yes' }, choices: [{ id: 'when:now', label: 'Now', checked: false }] },
      { id: 'go', label: 'Go', enabled: true },
    ];
    const { parts } = await shown({ rows: {}, menu }, { choose });
    for (const id of ['end', 'when:now']) {
      expect(await parts.choose('two', id, false)).toMatchObject({ ok: false, error: expect.stringContaining('confirm') });
    }
    expect(await parts.choose('two', 'when', true)).toMatchObject({ ok: false });
    expect(await parts.choose('two', 'nothing', true)).toMatchObject({ ok: false });
    expect(choose).not.toHaveBeenCalled();
    expect(await parts.choose('two', 'end', true)).toEqual({ ok: true });
    expect(await parts.choose('two', 'go', false)).toEqual({ ok: true });
    expect(choose.mock.calls).toEqual([['end'], ['go']]);
    expect(await parts.choose('three', 'go', false)).toBeNull();
  });
});

describe('the rows and the sessions of the parts', () => {
  it('a row the lock could not be written with is taken for what it says rightly', async () => {
    const { parts } = await shown(viewOf('two'), { components: () => ({ two: { state: 'odd', detail: 5n, port: '7', count: 3 } }) as never });
    expect(parts.rows()['two']).toEqual({ state: 'failed', detail: null, count: 3 });
  });

  it('each part has its own sessions', async () => {
    const at = (port: number) => ({ endpoint: () => ({ port, token: `t${port}` }) });
    const parts = new ServiceParts({ context: async () => ({}) as never, log: () => undefined });
    await parts.start([fakePart('one', [], { sessions: at(1) }), fakePart('two', [], { sessions: { endpoint: () => null } }), fakePart('three', [], { sessions: at(3) })]);
    expect(parts.sessions()).toEqual({ one: { port: 1, token: 't1' }, three: { port: 3, token: 't3' } });
  });
});
