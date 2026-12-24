import { describe, expect, it, vi } from 'vitest';
import { oneAtATime } from './one-at-a-time';

describe('oneAtATime', () => {
  it('runs once more for all who asked meanwhile, and never beside itself', async () => {
    const ends: (() => void)[] = [];
    const work = vi.fn(() => new Promise<void>((resolve) => ends.push(resolve)));
    const run = oneAtATime(work);
    const asked = [run(), run(), run()];
    expect(work).toHaveBeenCalledTimes(1);
    ends[0]!();
    await asked[0];
    await vi.waitFor(() => expect(work).toHaveBeenCalledTimes(2));
    ends[1]!();
    await Promise.all(asked);
    expect(work).toHaveBeenCalledTimes(2);
  });

  it('a run that fails fails who asked for it, and the next one runs', async () => {
    const work = vi.fn(async () => undefined).mockRejectedValueOnce(new Error('gone'));
    const run = oneAtATime(work);
    const [first, second] = [run(), run()];
    await expect(first).rejects.toThrow('gone');
    await second;
    expect(work).toHaveBeenCalledTimes(2);
  });
});
