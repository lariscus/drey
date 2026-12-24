import { describe, expect, it } from 'vitest';
import { jobLimit, sideBySide } from './side-by-side.mjs';

const GIB = 1024 ** 3;

describe('checks side by side', () => {
  it('as many as cores and free memory allow, never more than four, never none', () => {
    expect(jobLimit({ cores: 32, free: 20 * GIB })).toBe(4);
    expect(jobLimit({ cores: 8, free: 20 * GIB })).toBe(2);
    expect(jobLimit({ cores: 32, free: 5 * GIB })).toBe(2);
    expect(jobLimit({ cores: 2, free: GIB })).toBe(1);
  });

  it('never runs more than it may, and answers in the order of the tasks, whichever ends first', async () => {
    let running = 0;
    let most = 0;
    const ends = [];
    const run = (task) => new Promise((resolve) => {
      most = Math.max(most, ++running);
      ends.push(() => {
        running--;
        resolve(task * 10);
      });
    });
    const all = sideBySide([1, 2, 3], 2, run);
    ends[1]();
    await new Promise((resolve) => setImmediate(resolve));
    ends[2]();
    ends[0]();
    expect(await all).toEqual([10, 20, 30]);
    expect(most).toBe(2);
  });
});
