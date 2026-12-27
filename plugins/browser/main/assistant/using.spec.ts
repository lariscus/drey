import { describe, expect, it, vi } from 'vitest';
import type { PageDid, PageSend, UnaskedSearches } from '../../../../shared/plugin-api/web-tabs';
import type { Control } from '../../shared/controls';
import type { LastLook } from './page-use';
import { useControls } from './using';

const control = (id: string, kind: Control['kind'], label: string, more: Partial<Control> = {}): Control => ({ id, kind, label, now: '', form: 0, off: false, secret: false, posts: false, ...more });
const FORM = [control('c1', 'date', 'Date'), control('c2', 'button', 'Show sailings')];
const CALL = { fill: [{ control: 'c1', value: '2027-07-03' }], press: 'c2' };

/** `answers`: what he says to a question; it may change the page first. */
function world(answers: (page: { controls: readonly Control[]; visits: number }) => boolean, more: { held?: boolean; going?: () => void; onFill?: (page: { controls: readonly Control[]; visits: number }) => void } = {}) {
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
      controls: async () => ({ controls: state.controls, besides: [], cut: [] }),
      fill: async (id: string, value: string) => {
        steps.push(`${id}=${value}`);
        state.controls = state.controls.map((one) => (one.id === id ? { ...one, now: value } : one));
        more.onFill?.(state);
        return null;
      },
      press: async (id: string, { isSame }: LastLook) => ((await isSame()) ? (steps.push(`press ${id}`), null) : ('changed' as const)),
      quiet: async () => undefined,
      mark: async (id: string | null) => void steps.push(`mark ${id}`),
    },
  };
  const did: PageDid = { filled: [] };
  const run = (free: UnaskedSearches | null, call: { fill: readonly { control: string; value: string }[]; press: string | null } = CALL): Promise<boolean> =>
    useControls({ ...call, free }, did, { page: page as never, open: async () => undefined, going: more.going ?? (() => undefined), ask: async (send) => (asked.push(send), answers(state)) });
  return { run, state, did, steps, asked, holds };
}
const free = (count = 9): UnaskedSearches => ({ own: () => false, take: () => count-- > 0 });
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
    await at.run(free());
    expect([at.asked, at.steps, at.holds]).toEqual([[], done, [true, false]]);
    const posts = world(() => false, { held: true });
    await posts.run(free());
    expect(posts.did.fault).toEqual({ why: 'held' });
    expect(posts.steps.at(-1)).toBe('load https://ferries.example/fares');
    await posts.run(free());
    expect(posts.asked).toHaveLength(1);
  });

  it('asks again once the searches for this message of his are used up', async () => {
    const at = world(() => true);
    const left = free(1);
    await at.run(left);
    await at.run(left);
    expect(at.asked).toHaveLength(1);
  });

  it('types nothing where a field is named twice', async () => {
    const at = world(() => true);
    await at.run(null, { fill: [{ control: 'c1', value: '2027-01-01' }, { control: 'c1', value: '2027-07-03' }], press: null });
    expect([at.asked, at.steps, at.did.fault]).toEqual([[], [], { why: 'twice', at: 'c1' }]);
  });

  it.each([['asked', null], ['unasked', free()]])('does not press once the page changed while it was filled in, %s', async (_how, search) => {
    const at = world(() => true, { onFill: (page) => void (page.controls = [page.controls[0]!, { ...FORM[1]!, label: 'Book now', posts: true }]) });
    await at.run(search);
    expect(at.steps).not.toContain('press c2');
    expect(at.did).toEqual({ filled: [{ label: 'Date', value: '2027-07-03' }], fault: { why: 'changed', at: 'Show sailings' } });
  });

  it('types nothing into a field that became another one', async () => {
    const at = world(() => true, { onFill: (page) => void (page.controls = page.controls.map((one) => (one.id === 'c3' ? { ...one, label: 'Message to all' } : one))) });
    const controls = [FORM[0]!, control('c3', 'text', 'Name')];
    Object.assign(at.state, { controls });
    await at.run(null, { fill: [{ control: 'c1', value: '2027-07-03' }, { control: 'c3', value: 'Robin' }], press: null });
    expect(at.did.fault).toEqual({ why: 'changed', at: 'Name' });
    expect(at.steps).not.toContain('c3=Robin');
  });

  it('ends between two steps once he takes the page', async () => {
    const going = vi.fn().mockReturnValueOnce(undefined).mockReturnValueOnce(undefined).mockImplementation(() => {
      throw new Error('taken');
    });
    const at = world(() => true, { going });
    await expect(at.run(free())).rejects.toThrow('taken');
    expect(at.steps).toEqual(['c1=2027-07-03']);
  });
});
