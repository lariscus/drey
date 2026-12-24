import { describe, expect, it } from 'vitest';
import type { RunningServicePart, ServicePart, ServicePartContext } from '../../../shared/plugin-api/service-part';
import { fakePart, limitsOf } from './service-part.fake';
import { ServiceParts, partProblem } from './service-parts';

/** The parts of the service asked as one: order, refusals, and one part's failure that must not reach the others. */
const context = async (): Promise<ServicePartContext> => ({}) as ServicePartContext;

const partsOf = async (parts: readonly ServicePart[], logged: string[] = [], limits = limitsOf(5_000)): Promise<ServiceParts> => {
  const all = new ServiceParts({ context, log: (message) => logged.push(message), limits });
  await all.start(parts);
  return all;
};

/** Settles once every promise chain that is ready has run. */
const settled = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
const never = (): Promise<never> => new Promise(() => undefined);

describe('ServiceParts', () => {
  it('starts side by side and stops in reverse', async () => {
    const calls: string[] = [];
    const all = await partsOf([fakePart('one', calls), fakePart('two', calls)]);
    expect(Object.keys(all.rows())).toEqual(['one', 'two']);
    await all.stop();
    expect(calls).toEqual(['one:start', 'two:start', 'two:stop', 'one:stop']);
  });

  it('a part that does not start is shown as failed with its reason, and the others run', async () => {
    const calls: string[] = [];
    const logged: string[] = [];
    const broken: ServicePart = { ...fakePart('two', []), start: () => Promise.reject(new Error('no port')) };
    const all = await partsOf([broken, fakePart('one', calls)], logged);
    expect(all.rows()).toEqual({ two: { state: 'failed', detail: 'no port' }, one: { state: 'running', detail: null } });
    expect(all.ids()).toEqual(['one', 'two']);
    expect(logged[0]).toContain('two did not start');
    expect(await all.handOver('restart')).toEqual({ ok: true });
    expect(await all.control('two', 'start')).toMatchObject({ ok: false, error: expect.stringContaining('restart Drey Service') });
    await all.stop();
    expect(calls).toEqual(['one:start', 'one:handover:restart', 'one:stop']);
  });

  it('a part whose file did not load, or whose start throws at once, is one that failed', async () => {
    const all = new ServiceParts({ context, log: () => undefined });
    const thrown: ServicePart = {
      ...fakePart('two', []),
      start: () => {
        throw new Error('broken');
      },
    };
    await all.start([thrown], [{ id: 'my-crew', reason: 'no such file' }]);
    expect(all.rows()).toEqual({ 'my-crew': { state: 'failed', detail: 'no such file' }, two: { state: 'failed', detail: 'broken' } });
  });

  it('a part that hangs costs its limit; one that comes up later leaves its work and stops, and nothing is ended', async () => {
    const calls: string[] = [];
    const late = fakePart('late', calls);
    let open: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (open = resolve));
    const all = new ServiceParts({ context, log: () => undefined, limits: { ...limitsOf(5_000), start: 5 } });
    await all.start([{ ...late, start: (context) => gate.then(() => late.start(context)) }, fakePart('one', calls)]);
    expect(all.rows()).toMatchObject({ late: { state: 'failed', detail: expect.stringContaining('did not start within') }, one: { state: 'running' } });
    open();
    await settled();
    expect(calls).toEqual(['one:start', 'late:start', 'late:handover:restart', 'late:stop']);
    expect(all.rows()['late']?.state).toBe('failed');
  });

  it('all are asked first whether they can: one refusal, and no part has handed anything over', async () => {
    const calls: string[] = [];
    const busy: Partial<RunningServicePart> = { canHandOver: async () => ({ ok: false, error: 'a run is in its gate' }) };
    const all = await partsOf([fakePart('one', calls), fakePart('two', calls, busy), fakePart('three', calls)]);
    calls.length = 0;
    expect(await all.handOver('newer-build')).toEqual({ ok: false, error: 'a run is in its gate' });
    expect(calls).toEqual([]);
  });

  it('one that fails after all agreed: those told so far take their work up again, itself included', async () => {
    const back = (id: string, calls: string[]): Partial<RunningServicePart> => ({ takeBack: async () => void calls.push(`${id}:back`) });
    const failures: readonly RunningServicePart['handOver'][] = [
      async () => ({ ok: false, error: 'gone' }),
      () => Promise.reject(new Error('gone')),
      () => {
        throw new Error('gone');
      },
    ];
    for (const handOver of failures) {
      const calls: string[] = [];
      const all = await partsOf([fakePart('one', calls, back('one', calls)), fakePart('two', calls, { ...back('two', calls), handOver }), fakePart('three', calls, back('three', calls))]);
      calls.length = 0;
      expect(await all.handOver(null)).toMatchObject({ ok: false, error: expect.stringContaining('gone') });
      expect(calls).toEqual(['one:handover:none', 'one:back', 'two:back']);
    }
  });

  it('a hanging part costs its limit, is logged, and the next has its turn', async () => {
    const calls: string[] = [];
    const logged: string[] = [];
    const hanging: Partial<RunningServicePart> = { canHandOver: never, handOver: never, ready: never, preferencesChanged: never, endWork: never, stop: never };
    const all = await partsOf([fakePart('one', calls), fakePart('two', calls, hanging)], logged, limitsOf(5));
    calls.length = 0;
    expect(await all.handOver(null)).toEqual({ ok: false, error: 'two: no answer within 0.005 s' });
    await all.ready();
    await all.preferencesChanged();
    await all.endWork();
    await all.stop();
    expect(calls).toEqual(['one:ready', 'one:end', 'one:stop']);
    expect(logged.map((line) => line.split(' failed')[0])).toEqual(['two: canHandOver', 'two: ready', 'two: preferences', 'two: endWork', 'two: stop']);
  });

  it('a look that has not come back is not asked again; the other parts get theirs', async () => {
    let asked = 0;
    let done: () => void = () => undefined;
    let others = 0;
    const slow = (): Promise<void> => new Promise((resolve) => void (asked++, (done = resolve)));
    const all = await partsOf([fakePart('one', [], { tick: slow }), fakePart('two', [], { tick: async () => void others++ })], [], limitsOf(5));
    await all.tick();
    await all.tick();
    expect([asked, others]).toEqual([1, 2]);
    done();
    await settled();
    await all.tick();
    expect(asked).toBe(2);
  });

  it('an answer that throws is said once; the part is shown as failed and counts as one that has work', async () => {
    const logged: string[] = [];
    const boom = (): never => {
      throw new Error('boom');
    };
    const all = await partsOf([fakePart('one', []), fakePart('two', [], { components: boom, keepsAlive: boom, dreyClients: boom, sessions: { endpoint: boom } })], logged);
    for (let i = 0; i < 2; i++) {
      expect(all.rows()).toEqual({ one: { state: 'running', detail: null }, two: { state: 'failed', detail: 'boom' } });
      expect(all.heldBy()).toContain('two');
      expect(all.dreyClients()).toBe(0);
      expect(all.sessions()).toEqual({});
    }
    expect(logged).toHaveLength(4);
  });

  it("one part's failure is logged and the next has its turn", async () => {
    const calls: string[] = [];
    const logged: string[] = [];
    const all = await partsOf([fakePart('one', calls, { ready: () => Promise.reject(new Error('disk')) }), fakePart('two', calls)], logged);
    await all.ready();
    expect(calls).toContain('two:ready');
    expect(logged).toEqual(['one: ready failed: disk']);
  });

  it('is held by the first part that has a reason, and counts a Drey connected to two parts once', async () => {
    const all = await partsOf([fakePart('one', [], { dreyClients: () => 1 }), fakePart('two', [], { dreyClients: () => 1, keepsAlive: () => ({ reason: 'indexing' }) })]);
    expect(all.heldBy()).toBe('indexing');
    expect(all.dreyClients()).toBe(1);
  });

  it('takes an action to the part that has the component; one without actions refuses, an unknown name is null', async () => {
    const all = await partsOf([fakePart('one', []), fakePart('two', [], { control: async () => ({ ok: true }) })]);
    expect(await all.control('two', 'start')).toEqual({ ok: true });
    expect(await all.control('one', 'stop')).toEqual({ ok: false, error: 'one runs as long as the service runs' });
    expect(await all.control('three', 'stop')).toBeNull();
    expect(await all.control('constructor', 'stop')).toBeNull();
    const thrown = await partsOf([fakePart('one', [], { control: () => Promise.reject(new Error('no')) })]);
    expect(await thrown.control('one', 'stop')).toEqual({ ok: false, error: 'no' });
  });

  it('an action that hangs costs its limit', async () => {
    const logged: string[] = [];
    const all = await partsOf([fakePart('one', [], { control: never })], logged, limitsOf(5));
    expect(await all.control('one', 'restart')).toEqual({ ok: false, error: 'no answer within 0.005 s' });
    expect(logged).toEqual(['one: control failed: no answer within 0.005 s']);
  });

  it('shows what each part shows of itself; one without a view, and one that cannot say, is left out and said once', async () => {
    const logged: string[] = [];
    const view = { rows: { one: { label: 'One', detail: '', actions: [], settings: null } } };
    let answers = false;
    const all = await partsOf([fakePart('one', [], { view: async () => view }), fakePart('two', []), fakePart('three', [], { view: () => (answers ? Promise.resolve({ rows: {} }) : Promise.reject(new Error('no'))) })], logged);
    expect([await all.views(), await all.views()]).toEqual([{ one: view }, { one: view }]);
    expect(logged).toEqual(['three: view failed: no']);
    answers = true;
    expect(await all.views()).toEqual({ one: view, three: { rows: {} } });
  });

  it('a view on its way is not asked for again', async () => {
    let asked = 0;
    const all = await partsOf([fakePart('one', [], { view: () => (asked++, never()) })], [], limitsOf(5));
    expect(await Promise.all([all.views(), all.views()])).toEqual([{}, {}]);
    expect(await all.views()).toEqual({});
    expect(asked).toBe(1);
  });

  it('takes a choice to its part alone; one without a menu refuses, one that is not there is null', async () => {
    const all = await partsOf([fakePart('one', []), fakePart('two', [], { view: async () => ({ rows: {}, menu: ['pause', 'x'].map((id) => ({ id, label: id, enabled: true })) }), choose: async (entry) => (entry === 'pause' ? { ok: true } : { ok: false, error: `no ${entry}` }) })]);
    expect(await all.choose('two', 'pause', false)).toEqual({ ok: true });
    expect(await all.choose('two', 'x', false)).toEqual({ ok: false, error: 'no x' });
    expect(await all.choose('one', 'pause', false)).toEqual({ ok: false, error: 'one: its menu has no such entry' });
    expect(await all.choose('three', 'pause', false)).toBeNull();
  });

  it('a part with a component name that another part has is not started, and a row under a name it did not say is left out and said once', async () => {
    const calls: string[] = [];
    const logged: string[] = [];
    const all = await partsOf([fakePart('one', calls), fakePart('two', calls, {}, { componentNames: ['one'] }), fakePart('three', calls, { components: () => ({ one: { state: 'sleeping', detail: null } }) })], logged);
    expect(all.rows()).toEqual({ two: { state: 'failed', detail: expect.stringContaining('"one"') }, one: { state: 'running', detail: null } });
    all.rows();
    expect(logged.filter((line) => line.startsWith('three: its component "one" is left out'))).toHaveLength(1);
    expect(calls).toEqual(['one:start', 'three:start']);
  });

});

describe('partProblem', () => {
  it('names a part given twice or named like the shell, one built for another API, and a second one that wants the home', () => {
    const part = (id: string, over: Partial<ServicePart> = {}): ServicePart => fakePart(id, [], {}, over);
    expect(partProblem(part('two'), [part('one')])).toBeNull();
    expect(partProblem(part('one'), [part('one')])).toContain('given twice');
    expect(partProblem(part('One'), [])).toContain('not usable');
    expect(partProblem(part('window'), [])).toContain('not usable');
    expect(partProblem(part('two', { componentNames: ['service'] }), [])).toContain('"service"');
    expect(partProblem(part('two', { componentNames: ['a-b'] }), [])).toContain('"a-b"');
    expect(partProblem(part('one', { apiVersion: 2 }), [])).toContain('plugin API 2');
    expect(partProblem(part('two', { ownsHome: true }), [part('one', { ownsHome: true })])).toBe('the part "one" has the service home for itself');
    expect(partProblem(part('two', { ownsHome: true }), [], 'one')).toBe('the part "one" has the service home for itself');
    expect(partProblem(part('one', { ownsHome: true }), [], 'one')).toBeNull();
  });
});
