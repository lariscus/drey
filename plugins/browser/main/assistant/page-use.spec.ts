import { describe, expect, it, vi } from 'vitest';
import type { PageDriver } from '../driver/page-driver';
import { PageUse } from './page-use';

const asking = vi.hoisted(() => ({ ask: vi.fn<(code: string) => unknown>() }));
vi.mock('./reading-script', () => ({ askUsing: async (_contents: unknown, code: string) => asking.ask(code) }));

function world() {
  const steps: string[] = [];
  const state = { covered: false, driver: true };
  asking.ask.mockImplementation((code) => (steps.push(code.replace(/^dreyUsing\./, '')), code.includes('place(') ? (state.covered ? 'covered' : { x: 5, y: 6 }) : code.includes('pressed(') ? true : undefined));
  const contents = { insertCSS: async (css: string, options: object) => (steps.push(`css ${css.includes('iframe')} ${JSON.stringify(options)}`), 'k'), removeInsertedCSS: async () => void steps.push('css away') };
  const driver = { point: async () => void steps.push('point'), press: async () => void steps.push('press'), type: async () => undefined, quiet: async () => undefined };
  const use = new PageUse(contents as never, async () => {
    if (!state.driver) {
      throw new Error('no-driver');
    }
    return driver as unknown as PageDriver;
  });
  return { use, steps, state };
}

describe('a press', () => {
  it('looks once more with the mouse in place and the frames of the page out of the way', async () => {
    const { use, steps } = world();
    const isSame = async (): Promise<boolean> => (steps.push('look'), true);
    expect(await use.press('c1', { going: () => undefined, isSame })).toBeNull();
    expect(steps.slice(-8)).toEqual(['css true {"cssOrigin":"user"}', 'drawn()', 'guard("c1")', 'point', 'look', 'press', 'pressed()', 'css away']);
    expect(steps.filter((one) => one === 'pressed()')).toHaveLength(1);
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
