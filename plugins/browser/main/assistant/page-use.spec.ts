import { describe, expect, it, vi } from 'vitest';
import type { PageDriver } from '../driver/page-driver';
import { PageUse } from './page-use';

const asking = vi.hoisted(() => ({ ask: vi.fn<(code: string) => unknown>(), hear: vi.fn<(code: string) => Promise<unknown>>() }));
vi.mock('./reading-script', () => ({ askUsing: async (_contents: unknown, code: string) => asking.ask(code), hearUsing: async (_contents: unknown, code: string) => asking.hear(code) }));

function world() {
  const steps: string[] = [];
  const state = { covered: false, driver: true, pressing: () => undefined as void };
  asking.ask.mockImplementation((code) => (steps.push(code.replace(/^dreyUsing\./, '')), code.includes('place(') ? (state.covered ? 'covered' : { x: 5, y: 6 }) : code.includes('pressed(') ? true : undefined));
  const contents = { insertCSS: async (css: string, options: object) => (steps.push(`css ${css.includes('iframe')} ${JSON.stringify(options)}`), 'k'), removeInsertedCSS: async () => void steps.push('css away'), getZoomFactor: () => 1.5 };
  const driver = { point: async () => void steps.push('point'), press: async () => (steps.push('press'), state.pressing()), type: async () => undefined, quiet: async () => undefined };
  const use = new PageUse(contents as never, async () => {
    if (!state.driver) {
      throw new Error('no-driver');
    }
    return driver as unknown as PageDriver;
  });
  return { use, steps, state };
}

describe('the owner in a page inside this one', () => {
  it('is listened for with each look at the page', async () => {
    const { use } = world();
    const heard: string[] = [];
    use.usedInFrame = (how) => void heard.push(how);
    asking.ask.mockReturnValue({ controls: [] });
    asking.hear.mockResolvedValueOnce('focus').mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('gone')).mockResolvedValueOnce('press');
    for (let look = 0; look < 4; look += 1) {
      await use.controls();
    }
    await vi.waitFor(() => expect(heard).toEqual(['focus', 'press']));
  });

  it('is not what the browser counts because Drey loads another page', async () => {
    vi.useFakeTimers();
    try {
      const { use } = world();
      const heard: string[] = [];
      use.usedInFrame = (how) => void heard.push(how);
      asking.ask.mockReturnValue({ controls: [] });
      asking.hear.mockReset();
      asking.hear.mockResolvedValueOnce('counted').mockResolvedValueOnce('press').mockReturnValue(new Promise(() => undefined));
      use.loads();
      await use.controls();
      await vi.advanceTimersByTimeAsync(0);
      expect(heard).toEqual(['press']); // the focus went into a frame: that was he
      await vi.advanceTimersByTimeAsync(6000);
      asking.hear.mockResolvedValueOnce('counted');
      await use.controls();
      await vi.advanceTimersByTimeAsync(0);
      expect(heard).toEqual(['press', 'press']);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a press', () => {
  it('looks once more with the mouse in place and the frames of the page out of the way', async () => {
    const { use, steps } = world();
    const isSame = async (): Promise<boolean> => (steps.push('look'), true);
    expect(await use.press('c1', { going: () => undefined, isSame })).toBeNull();
    expect(steps.slice(-8)).toEqual(['css true {"cssOrigin":"user"}', 'drawn()', 'guard("c1")', 'point', 'look', 'press', 'pressed()', 'css away']);
    expect(steps.filter((one) => one === 'pressed()')).toHaveLength(1);
  });

  it('is its own once and only where it arrives, also on a page that is made larger', async () => {
    const { use, state } = world();
    const at = (x: number, y: number): boolean => use.isOwnPress({ type: 'mouseDown', x, y } as never);
    const heard: boolean[] = [];
    state.pressing = () => void heard.push(at(700, 500), at(8, 9), at(8, 9));
    expect(at(5, 6)).toBe(false);
    await use.press('c1', { going: () => undefined, isSame: async () => true });
    expect(heard).toEqual([false, true, false]);
    state.pressing = () => undefined;
    await use.press('c1', { going: () => undefined, isSame: async () => true });
    expect(at(5, 6)).toBe(false);
  });

  it('does not happen on a page that is not the same', async () => {
    const { use, steps } = world();
    expect(await use.press('c1', { going: () => undefined, isSame: async () => false })).toBe('changed');
    expect(steps).not.toContain('press');
    expect(use.isLeading).toBe(false);
  });

  it('does not outlive his take-over, also where the driver is back by then', async () => {
    const { use, steps, state } = world();
    state.covered = true;
    let over = false;
    const going = (): void => {
      if (over) {
        throw new Error('taken');
      }
    };
    const pressed = use.press('c1', { going, isSame: async () => true });
    await vi.waitFor(() => expect(steps).toContain('place("c1")'));
    over = true;
    state.covered = false;
    await expect(pressed).rejects.toThrow('taken');
    expect(steps).not.toContain('press');
  });

  it('does not happen where he takes the page during the last look', async () => {
    const { use, steps } = world();
    let over = false;
    const going = (): void => {
      if (over) {
        throw new Error('taken');
      }
    };
    await expect(use.press('c1', { going, isSame: async () => (over = true) })).rejects.toThrow('taken');
    expect(steps).not.toContain('press');
    expect(steps.slice(-2)).toEqual(['pressed()', 'css away']); // his own clicks reach the page again
  });
});
