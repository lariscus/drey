import { describe, expect, it } from 'vitest';
import { EMPTY_RING, minutesUntil, ringOf, ringShapeOf, toneOfPercent, usedPercentOf, type RingWindow } from './usage-ring';

const win = (over: Partial<RingWindow>): RingWindow => ({ name: '5h', remaining: null, resetsAt: null, ...over });

describe('usedPercentOf', () => {
  it('reads the share left as a share used', () => {
    expect(usedPercentOf(win({ remaining: 0.14 }))).toBe(86);
  });
  it('reads a counted window against its limit, capped at 100', () => {
    expect(usedPercentOf(win({ used: 412, limit: 1000 }))).toBe(41);
    expect(usedPercentOf(win({ used: 2000, limit: 1000 }))).toBe(100);
  });
  it('cannot tell a count without a limit or an unread window', () => {
    expect(usedPercentOf(win({ used: 14 }))).toBeNull();
    expect(usedPercentOf(win({}))).toBeNull();
  });
  it('a refused window is full whatever it says', () => {
    expect(usedPercentOf(win({ remaining: 0.5, rejected: true }))).toBe(100);
  });
});

describe('toneOfPercent', () => {
  it('is quiet up to 80, warns above, red at 100', () => {
    expect(toneOfPercent(80)).toBe('quiet');
    expect(toneOfPercent(81)).toBe('warn');
    expect(toneOfPercent(99)).toBe('warn');
    expect(toneOfPercent(100)).toBe('bad');
    expect(toneOfPercent(null)).toBe('quiet');
    expect(toneOfPercent(40, true)).toBe('bad');
  });
});

describe('ringOf', () => {
  it('shows the tightest window with its release time', () => {
    const ring = ringOf([win({ name: '5h', remaining: 0.14, resetsAt: '2026-12-05T16:40:00Z' }), win({ name: '7d', remaining: 0.59, resetsAt: '2026-12-07T09:00:00Z' })]);
    expect(ring).toEqual({ percent: 86, tone: 'warn', window: '5h', releaseAt: '2026-12-05T16:40:00Z' });
  });
  it('is red and carries the time when a window is full', () => {
    const ring = ringOf([win({ name: '5h', remaining: 0, resetsAt: '2026-12-05T16:40:00Z' }), win({ name: '7d', remaining: 0.42 })]);
    expect(ring.tone).toBe('bad');
    expect(ring.releaseAt).toBe('2026-12-05T16:40:00Z');
  });
  it('of two equally full windows names the one that frees later', () => {
    const ring = ringOf([win({ name: '5h', remaining: 0.5, resetsAt: '2026-12-05T16:40:00Z' }), win({ name: '7d', remaining: 0.5, resetsAt: '2026-12-07T09:00:00Z' })]);
    expect(ring.window).toBe('7d');
  });
  it('is empty when no window can tell (no limits reported, no quota typed in)', () => {
    expect(ringOf([win({ name: 'month', used: 14 })])).toEqual(EMPTY_RING);
    expect(ringOf([])).toEqual(EMPTY_RING);
  });
});

describe('minutesUntil', () => {
  const now = new Date('2026-12-05T15:48:00Z');
  it('counts whole minutes up and never goes negative', () => {
    expect(minutesUntil('2026-12-05T16:40:00Z', now)).toBe(52);
    expect(minutesUntil('2026-12-05T15:00:00Z', now)).toBe(0);
    expect(minutesUntil(null, now)).toBeNull();
    expect(minutesUntil('soon', now)).toBeNull();
  });
});

describe('ringShapeOf', () => {
  it("uses the board's stroke by size and a dashed track for an empty ring", () => {
    expect(ringShapeOf(14, 50).stroke).toBe(2.5);
    expect(ringShapeOf(26, 50).stroke).toBe(3.5);
    expect(ringShapeOf(14, null)).toMatchObject({ dashed: true, arc: '' });
  });
  it('draws the arc as long as the used share, a full ring at 100', () => {
    const half = ringShapeOf(26, 50);
    const [drawn] = half.arc.split(' ').map(Number);
    expect(drawn).toBeCloseTo(half.circumference / 2, 5);
    const full = ringShapeOf(26, 100);
    expect(Number(full.arc.split(' ')[0])).toBeCloseTo(full.circumference, 5);
  });
});
