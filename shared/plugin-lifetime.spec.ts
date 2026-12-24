import { describe, expect, it, vi } from 'vitest';
import { endInTime, PluginRegistrations, startInTime } from './plugin-lifetime';

/** How many registrations are still noted: each one left is run by `end`. */
const kept = (registrations: PluginRegistrations, guard: { calls: number }): number => {
  guard.calls = 0;
  registrations.end();
  return guard.calls;
};

describe('PluginRegistrations', () => {
  const counted = () => {
    const guard = { calls: 0 };
    const late = vi.fn();
    const registrations = new PluginRegistrations((letGo) => ((guard.calls += 1), letGo()), late);
    return { guard, late, registrations };
  };

  it('forgets what the plugin lets go of itself, so a panel that subscribes on every mount grows no list', () => {
    const { registrations, guard } = counted();
    const letGo = vi.fn();
    for (let mount = 0; mount < 100; mount += 1) {
      registrations.track(letGo)();
    }
    expect(letGo).toHaveBeenCalledTimes(100);
    expect(kept(registrations, guard)).toBe(0);
  });

  it('takes everything back once, in order, and a second let-go does nothing', () => {
    const { registrations } = counted();
    const order: string[] = [];
    const first = registrations.track(() => order.push('first'));
    registrations.track(() => order.push('second'));
    registrations.end();
    first();
    registrations.end();
    expect(order).toEqual(['first', 'second']);
  });

  it('takes back at once what comes after the end, starts nothing then, and says so', () => {
    const { registrations, late } = counted();
    registrations.end();
    const letGo = vi.fn();
    const start = vi.fn(() => letGo);
    registrations.track(letGo);
    registrations.untilEnd(start);
    expect(letGo).toHaveBeenCalledTimes(1);
    expect(start).not.toHaveBeenCalled();
    expect(registrations.allows()).toBe(false);
    expect(late).toHaveBeenCalledTimes(3);
  });

  it('keeps nothing of a thing that ended by itself, and stops one that still runs', () => {
    const { registrations, guard } = counted();
    let ended: () => void = () => undefined;
    const stop = vi.fn();
    registrations.untilEnd((done) => ((ended = done), stop));
    ended();
    registrations.untilEnd(() => stop);
    expect(kept(registrations, guard)).toBe(1);
    expect(stop).toHaveBeenCalledTimes(1);
  });
});

describe('the limits', () => {
  it('gives a start up after its limit and hears of its late end', async () => {
    const late = vi.fn();
    let done: () => void = () => undefined;
    const start = startInTime(() => new Promise<void>((resolve) => (done = resolve)), 5, late);
    await expect(start).rejects.toThrow('did not end within 0.005 seconds');
    done();
    await vi.waitFor(() => expect(late).toHaveBeenCalledWith());
  });

  it('passes the answer and the error of a start in time through', async () => {
    const late = vi.fn();
    expect(await startInTime(() => Promise.resolve(7), 1000, late)).toBe(7);
    await expect(startInTime(() => Promise.reject(new Error('no')), 1000, late)).rejects.toThrow('no');
    expect(late).not.toHaveBeenCalled();
  });

  it('counts the limit from when every end was called, however long a call takes', async () => {
    const block = async (): Promise<void> => {
      const until = Date.now() + 60;
      while (Date.now() < until);
    };
    const second = vi.fn(() => new Promise<void>((resolve) => setTimeout(resolve, 5)));
    expect(await endInTime(new Map([['blocks', block], ['second', second]]), 40)).toEqual([]);
  });

  it('runs all ends together and names those it did not wait for', async () => {
    const quick = vi.fn(() => Promise.resolve());
    const ends = new Map([['slow', () => new Promise<void>(() => undefined)], ['quick', quick]]);
    expect(await endInTime(ends, 5)).toEqual(['slow']);
    expect(quick).toHaveBeenCalledTimes(1);
    expect(await endInTime(new Map([['quick', quick]]), 1000)).toEqual([]);
  });
});
