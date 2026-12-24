import { describe, expect, it, vi } from 'vitest';
import { FirstSight } from './first-sight';

/**
 * D-185: a view of the frame opens its bottom dock folded, so the Terminal panel's first sight is often the
 * owner's own *New terminal*. That one is the terminal then -- the first sight opens no other beside it -- and
 * it waits for what the first look brings back.
 */

/** A step the test lets go when it chooses. */
interface Gate {
  readonly wait: Promise<void>;
  go(): void;
}

function gate(): Gate {
  let go!: () => void;
  const wait = new Promise<void>((resolve) => {
    go = resolve;
  });
  return { wait, go };
}

const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * The panel as the first sight sees it: the look brings `saved` tabs back -- once `look` lets it, at once without
 * one -- and a terminal that opens is named in `opened`: the first sight's or the requested one's.
 */
function rig(saved: number, look?: Gate) {
  let tabs = 0;
  let looks = 0;
  const opened: string[] = [];
  const first = new FirstSight(
    async () => {
      looks += 1;
      await look?.wait;
      tabs = saved;
    },
    async () => {
      opened.push('first sight');
    },
    () => tabs === 0,
  );
  /** What the panel does for *New terminal*: it waits for the first look, then opens its terminal. */
  const request = async (): Promise<void> => {
    await first.beforeRequest();
    opened.push('requested');
  };
  return { first, opened, request, looks: () => looks };
}

describe('the first sight of the Terminal panel (D-185)', () => {
  it('the panel seen, nothing saved: the first sight opens one terminal', async () => {
    const { first, opened } = rig(0);
    first.seen();
    await vi.waitFor(() => expect(opened).toEqual(['first sight']));
  });

  it('the panel seen with saved tabs: they come back, and none opens', async () => {
    const { first, opened, looks } = rig(2);
    first.seen();
    await settled();
    expect(looks()).toBe(1);
    expect(opened).toEqual([]);
  });

  it('*New terminal* shows a panel never seen, nothing saved: exactly one terminal, the requested one', async () => {
    const { first, opened, request, looks } = rig(0);
    await request();
    await settled();
    expect(looks()).toBe(1);
    expect(opened).toEqual(['requested']);
  });

  it('*New terminal* shows a panel never seen with saved tabs: they come back first, then the requested one', async () => {
    const look = gate();
    const { opened, request, looks } = rig(2, look);
    const asked = request();
    await settled();
    expect(opened).toEqual([]);

    look.go();
    await asked;
    expect(looks()).toBe(1);
    expect(opened).toEqual(['requested']);
  });

  it('the panel seen and *New terminal* before the first look is done, nothing saved: one terminal, not two', async () => {
    const look = gate();
    const { first, opened, request, looks } = rig(0, look);
    first.seen();
    const asked = request();
    look.go();
    await asked;
    await settled();
    expect(looks()).toBe(1);
    expect(opened).toEqual(['requested']);
  });

  it('seen twice while the first look runs: one look, one terminal', async () => {
    const look = gate();
    const { first, opened, looks } = rig(0, look);
    first.seen();
    first.seen();
    look.go();
    await vi.waitFor(() => expect(opened).toEqual(['first sight']));
    expect(looks()).toBe(1);
  });

  it('a request after the first sight opened its terminal adds one, as on a panel that was open', async () => {
    const { first, opened, request } = rig(0);
    first.seen();
    await vi.waitFor(() => expect(opened).toEqual(['first sight']));
    await request();
    expect(opened).toEqual(['first sight', 'requested']);
  });

  it('a first look that fails costs the saved tabs, never the requested terminal', async () => {
    const opened: string[] = [];
    const first = new FirstSight(
      () => Promise.reject(new Error('the config could not be read')),
      async () => {
        opened.push('first sight');
      },
      () => false,
    );
    await expect(first.beforeRequest()).resolves.toBeUndefined();
    opened.push('requested');
    expect(opened).toEqual(['requested']);
  });
});
