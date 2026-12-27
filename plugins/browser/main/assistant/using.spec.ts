import { describe, expect, it, vi } from 'vitest';
import type { PageDid, PageSend } from '../../../../shared/plugin-api/web-tabs';
import type { Control } from '../../shared/controls';
import { useControls } from './using';

const control = (id: string, kind: Control['kind'], label: string, more: Partial<Control> = {}): Control => ({ id, kind, label, now: '', form: 0, off: false, secret: false, posts: false, ...more });
const FORM = [control('c1', 'date', 'Date'), control('c2', 'button', 'Show sailings')];
const CALL = { fill: [{ control: 'c1', value: '2027-07-03' }], press: 'c2' };

/** `answers`: what he says to a question; it may change the page first. */
function world(answers: (page: { controls: readonly Control[]; visits: number }) => boolean, more: { held?: boolean; going?: () => void } = {}) {
  const state = { controls: FORM as readonly Control[], visits: 1 };
  const steps: string[] = [];
  const asked: PageSend[] = [];
  const holds: boolean[] = [];
  const forms = { wasHeld: false, hold: (on: boolean) => (holds.push(on), (forms.wasHeld ||= on && more.held === true)) };
  const page = {
    take: async () => undefined,
    settled: async () => undefined,
    contents: { getURL: () => 'https://ferries.example/fares' },
    load: async (address: string) => void steps.push(`load ${address}`),
    get visits() {
      return state.visits;
    },
    forms,
    use: {
      controls: async () => state.controls,
      fill: async (id: string, value: string) => (steps.push(`${id}=${value}`), null),
      press: async (id: string) => (steps.push(`press ${id}`), null),
      quiet: async () => undefined,
      mark: async (id: string | null) => void steps.push(`mark ${id}`),
    },
  };
  const did: PageDid = { filled: [] };
  const run = (free: ((words: string) => boolean) | null, call = CALL): Promise<boolean> =>
    useControls({ ...call, free }, did, { page: page as never, open: async () => undefined, going: more.going ?? (() => undefined), ask: async (send) => (asked.push(send), answers(state)) });
  return { run, did, steps, asked, holds };
}
const done = ['c1=2027-07-03', 'press c2'];

describe('working with a page', () => {
  it('asks before the first letter, with the button outlined, and does then what he allowed', async () => {
    const at = world(() => true);
    expect(await at.run(null)).toBe(true);
    expect(at.asked).toEqual([{ fields: [{ label: 'Date', value: '2027-07-03', typed: true }], button: 'Show sailings' }]);
    expect(at.steps).toEqual(['mark c2', 'mark null', ...done]);
    expect(at.did).toEqual({ filled: [{ label: 'Date', value: '2027-07-03' }], pressed: 'Show sailings' });
  });

  it('does nothing after his no', async () => {
    const at = world(() => false);
    expect(await at.run(null)).toBe(false);
    expect(at.steps).toEqual(['mark c2', 'mark null']);
  });

  it.each([
    ['its button says something else', (page: { controls: readonly Control[] }) => void (page.controls = [FORM[0]!, { ...FORM[1]!, label: 'Pay now' }])],
    ['another page stands there', (page: { visits: number }) => void (page.visits += 1)],
  ])('does nothing where, while he is asked, %s', async (_what, change) => {
    const at = world((page) => (change(page), true));
    await at.run(null);
    expect(at.steps).toEqual(['mark c2', 'mark null']);
    expect(at.did.fault).toEqual({ why: 'changed' });
  });

  it('lets a search go unasked where he allowed that, and holds a form it would post', async () => {
    const at = world(() => false);
    await at.run(() => false);
    expect([at.asked, at.steps, at.holds]).toEqual([[], done, [true, false]]);
    const posts = world(() => false, { held: true });
    await posts.run(() => false);
    expect(posts.did.fault).toEqual({ why: 'held' });
    expect(posts.steps.at(-1)).toBe('load https://ferries.example/fares');
    await posts.run(() => false);
    expect(posts.asked).toHaveLength(1);
  });

  it('ends between two steps once he takes the page', async () => {
    const going = vi.fn().mockReturnValueOnce(undefined).mockImplementation(() => {
      throw new Error('taken');
    });
    const at = world(() => true, { going });
    await expect(at.run(() => false)).rejects.toThrow('taken');
    expect(at.steps).toEqual(['c1=2027-07-03']);
  });
});
