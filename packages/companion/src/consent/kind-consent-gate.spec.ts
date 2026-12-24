import type { ConsentKind } from '../core/consent-gate';
import { InProcessCardBook } from './in-process-card-book';
import { KindConsentGate } from './kind-consent-gate';

interface Rename {
  readonly from: string;
  readonly to: string;
}

function setUp(run: ConsentKind<Rename>['run'] = () => Promise.resolve({ ok: true })): { gate: KindConsentGate; runs: Rename[] } {
  const runs: Rename[] = [];
  const gate = new KindConsentGate(new InProcessCardBook());
  gate.register<Rename>('rename', {
    summary: (payload) => `${payload.from} -> ${payload.to}`,
    refuse: (payload) => (payload.to.trim() === '' ? 'A name is needed.' : null),
    run: async (payload) => {
      runs.push(payload);
      return run(payload);
    },
  });
  return { gate, runs };
}

describe('KindConsentGate — only what the owner confirmed runs (ADR-0108)', () => {
  it('turns a proposal into a pending card and runs nothing', async () => {
    const { gate, runs } = setUp();
    const outcome = await gate.propose('rename', { from: 'a', to: 'b' });
    expect(outcome).toEqual({ ok: true, card: { id: 'c-1', kind: 'rename', payload: { from: 'a', to: 'b' }, summary: 'a -> b', state: 'pending' } });
    expect(runs).toEqual([]);
    expect(await gate.pending()).toHaveLength(1);
  });

  it('runs a confirmed card once and records its result', async () => {
    const { gate, runs } = setUp();
    await gate.propose('rename', { from: 'a', to: 'b' });
    expect(await gate.confirm('c-1')).toMatchObject({ ok: true, card: { state: 'confirmed', result: { ok: true } } });
    expect(await gate.confirm('c-1')).toEqual({ ok: false, error: 'Card c-1 is already decided.' });
    expect(runs).toHaveLength(1);
    expect(await gate.pending()).toEqual([]);
  });

  it('refuses a second confirm while the first still runs', async () => {
    let release: () => void = () => undefined;
    const { gate, runs } = setUp(() => new Promise((resolve) => (release = () => resolve({ ok: true }))));
    await gate.propose('rename', { from: 'a', to: 'b' });
    const first = gate.confirm('c-1');
    await Promise.resolve();
    await Promise.resolve();
    expect(await gate.confirm('c-1')).toEqual({ ok: false, error: 'Card c-1 is already decided.' });
    release();
    await first;
    expect(runs).toHaveLength(1);
  });

  it('two confirms in the same tick run the card once (a double click, the desk and the phone)', async () => {
    const { gate, runs } = setUp();
    await gate.propose('rename', { from: 'a', to: 'b' });
    const [first, second] = await Promise.all([gate.confirm('c-1'), gate.confirm('c-1')]);
    expect(runs).toHaveLength(1);
    expect(first.ok).toBe(true);
    expect(second).toEqual({ ok: false, error: 'Card c-1 is already decided.' });
    expect((await gate.confirm('c-1')).ok).toBe(false);
  });

  it('a confirm and a dismiss in the same tick: the first decides, nothing runs twice', async () => {
    const { gate, runs } = setUp();
    await gate.propose('rename', { from: 'a', to: 'b' });
    const [dismissed, confirmed] = await Promise.all([gate.dismiss('c-1'), gate.confirm('c-1')]);
    expect(dismissed.ok && dismissed.card.state).toBe('dismissed');
    expect(confirmed.ok).toBe(false);
    expect(runs).toEqual([]);
  });

  it('a refused decision releases the card: an unknown id, then the real card still confirms', async () => {
    const { gate, runs } = setUp();
    await gate.propose('rename', { from: 'a', to: 'b' });
    expect(await gate.confirm('c-9')).toEqual({ ok: false, error: 'No card c-9.' });
    expect((await gate.confirm('c-1')).ok).toBe(true);
    expect(runs).toHaveLength(1);
  });

  it('dismiss runs nothing and closes the card', async () => {
    const { gate, runs } = setUp();
    await gate.propose('rename', { from: 'a', to: 'b' });
    expect(await gate.dismiss('c-1')).toMatchObject({ ok: true, card: { state: 'dismissed' } });
    expect(await gate.confirm('c-1')).toMatchObject({ ok: false });
    expect(runs).toEqual([]);
  });

  it('draws no card for an unknown kind or a refused payload', async () => {
    const { gate } = setUp();
    expect(await gate.propose('delete', {})).toEqual({ ok: false, error: 'Unknown proposal kind "delete".' });
    expect(await gate.propose('rename', { from: 'a', to: ' ' })).toEqual({ ok: false, error: 'A name is needed.' });
    expect(await gate.pending()).toEqual([]);
  });

  it('a run that throws is a failed result on the card', async () => {
    const { gate } = setUp(() => Promise.reject(new Error('board is gone')));
    await gate.propose('rename', { from: 'a', to: 'b' });
    expect(await gate.confirm('c-1')).toMatchObject({ ok: true, card: { state: 'confirmed', result: { ok: false, error: 'board is gone' } } });
  });

  it('a kind is registered once', () => {
    const { gate } = setUp();
    expect(() => gate.register('rename', { summary: () => '', run: () => Promise.resolve({ ok: true }) })).toThrow('already registered');
  });

  it('an unknown card cannot be decided', async () => {
    const { gate } = setUp();
    expect(await gate.confirm('c-9')).toEqual({ ok: false, error: 'No card c-9.' });
    expect(await gate.dismiss('c-9')).toEqual({ ok: false, error: 'No card c-9.' });
  });
});
