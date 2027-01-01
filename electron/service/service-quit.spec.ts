import { describe, expect, it, vi } from 'vitest';
import type { AskOptions } from '../../shared/plugin-api';
import { serviceQuitGuard, type ServiceQuitDeps } from './service-quit';

/** What Drey Service does when Drey quits: it ends with nothing to do, else the owner is asked. */
const NONE = { count: 0, words: [], other: 0 };
function rig(over: Partial<ServiceQuitDeps> & { readonly answer?: number } = {}) {
  const calls: string[] = [];
  const ask = vi.fn(async (_options: AskOptions) => over.answer ?? 2);
  const guard = serviceQuitGuard({
    outlives: async () => false,
    keepOn: async () => (calls.push('keep'), null),
    work: async () => ({ count: 2, words: [], other: 2, waiting: NONE, sure: true }),
    endWork: async () => void calls.push('end'),
    endIdle: async () => void calls.push('idle'),
    leave: () => void calls.push('leave'),
    ask,
    t: (key, params) => `${key}${params === undefined ? '' : JSON.stringify(params)}`,
    log: () => undefined,
    ...over,
  });
  return { guard, ask, calls };
}

describe('Drey Service when Drey quits', () => {
  it('ends what this Drey has there and itself without a question when nothing runs or waits, also when it is set to outlive Drey', async () => {
    for (const outlives of [true, false]) {
      const { guard, ask, calls } = rig({ outlives: async () => outlives, work: async () => ({ ...NONE, waiting: NONE, sure: true }) });
      expect(await guard()).toBe(true);
      expect(ask).not.toHaveBeenCalled();
      expect(calls).toEqual(['idle', 'leave']);
    }
  });

  it('is left alone when a part could not say whether it has work; what the others have there ends all the same', async () => {
    for (const [work, ends] of [[async () => ({ ...NONE, waiting: NONE, sure: false }), ['idle']], [() => Promise.reject(new Error('gone')), []]] as const) {
      const { guard, calls } = rig({ work });
      expect(await guard()).toBe(true);
      expect(calls).toEqual(ends);
    }
  });

  it('asks about what runs and what is about to start; No is preferred, Cancel the way out', async () => {
    const { guard, ask } = rig({ outlives: async () => true, work: async () => ({ count: 5, words: ['2 syncs run.'], other: 3, waiting: { count: 1, words: [], other: 1 }, sure: true }) });
    await guard();
    expect(ask.mock.calls[0]![0]).toMatchObject({
      message: '2 syncs run. service_quit.message{"count":3} service_quit.waiting{"count":1}',
      buttons: ['service_quit.keep', 'service_quit.stop', 'service_quit.cancel'],
      cancel: 2,
      preferred: 1,
    });
  });

  it('Yes keeps it, No ends the work and the service, Cancel keeps Drey open', async () => {
    for (const [answer, quits, calls] of [[0, true, ['keep']], [1, true, ['end', 'leave']], [2, false, []]] as const) {
      const asked = rig({ answer });
      expect(await asked.guard()).toBe(quits);
      expect(asked.calls).toEqual(calls);
    }
    const on = rig({ answer: 0, outlives: async () => true });
    await on.guard();
    expect(on.calls).toEqual([]);
  });

  it('Yes that was not stored in time is in the log, and Drey quits', async () => {
    const log = vi.fn();
    expect(await rig({ answer: 0, keepOn: async () => 'too late', log }).guard()).toBe(true);
    expect(log.mock.calls).toEqual([['the background service was not switched on at quit: too late', 'warn']]);
  });
});
