import { describe, expect, it } from 'vitest';
import { Clipping } from './clipping';

const OLD = Buffer.from('old picture');
const NEW = Buffer.from('new picture');

/** The function's life as steps of a quarter second: who has the focus and what the clipboard holds; the last step stays. */
function run(before: Buffer | null, steps: readonly { readonly focused: boolean; readonly picture: Buffer | null }[]) {
  const seen = { opened: false, waits: 0, back: -1 };
  const step = () => steps[Math.min(seen.waits, steps.length - 1)]!;
  const clipping = new Clipping({
    open: async () => void (seen.opened = true),
    picture: async () => (seen.opened ? step().picture : before),
    focused: () => step().focused,
    wait: async () => void seen.waits++,
  });
  return { seen, clipping, taken: () => clipping.take(() => (seen.back = seen.waits)) };
}

const away = (picture: Buffer | null) => ({ focused: false, picture });
const onSlip = (picture: Buffer | null) => ({ focused: true, picture });

describe('Clipping', () => {
  it('takes the new picture, never the one that was on the clipboard before', async () => {
    const { taken, seen } = run(OLD, [onSlip(OLD), away(OLD), away(OLD), away(NEW)]);
    expect(await taken()).toBe(NEW);
    expect(seen.waits).toBe(3);
  });

  it('ends without a picture when the function was cancelled, and lets the slip come back at once', async () => {
    const { taken, seen } = run(OLD, [onSlip(OLD), away(OLD), away(OLD), onSlip(OLD)]);
    expect(await taken()).toBeNull();
    expect(seen.back).toBe(4);
  });

  it('is not fooled by a focus that only passes by while the function comes up', async () => {
    const { taken, seen } = run(null, [away(null), onSlip(null), away(null), away(null), away(NEW)]);
    expect(await taken()).toBe(NEW);
    expect(seen.back).toBe(-1);
  });

  it('gives up when nothing of the function is to be seen, and when the slip is wanted', async () => {
    expect(await run(null, [onSlip(null)]).taken()).toBeNull();
    const stopped = run(null, [away(null)]);
    stopped.clipping.stop();
    expect(await stopped.taken()).toBeNull();
  });

  it('is not started when the clipboard cannot be read: the picture on it would pass for the new one', async () => {
    let opened = false;
    const clipping = new Clipping({
      open: async () => void (opened = true),
      picture: () => Promise.reject(new Error('held')),
      focused: () => true,
      wait: async () => undefined,
    });
    await expect(clipping.take(() => undefined)).rejects.toThrow('held');
    expect(opened).toBe(false);
  });
});
