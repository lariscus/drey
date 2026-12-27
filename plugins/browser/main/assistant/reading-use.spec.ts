import { describe, expect, it, vi } from 'vitest';
import type { WebTabNeed } from '../../../../shared/plugin-api/web-tabs';
import { Reading } from './reading';

/** Working with the page that stands there, as one reading: his answer, his hand in the page, a site he may be signed in to. */
const CONTROLS = [
  { id: 'c1', kind: 'text', label: 'Name', now: 'Robin', form: 0, off: false, secret: false, posts: false },
  { id: 'c2', kind: 'date', label: 'Date', now: '2027-07-03', form: 0, off: false, secret: false, posts: false },
  { id: 'c3', kind: 'button', label: 'Show sailings', now: '', form: 0, off: false, secret: false, posts: false },
];

function using(options: { his?: boolean; fields?: readonly string[] } = {}) {
  const steps: string[] = [];
  const holds: boolean[] = [];
  const hold = { fill: async (): Promise<void> => undefined };
  let controls = CONTROLS.filter(({ id }) => (options.fields ?? ['c2', 'c3']).includes(id));
  const page = {
    visits: 1,
    contents: { getURL: () => 'https://ferries.example/fares', getTitle: () => 'Ferries', stop: vi.fn() },
    take: async () => undefined,
    letGo: async () => undefined,
    settled: async () => undefined,
    facts: async () => ({ status: 200, frames: [], text: 900, password: false }),
    html: async () => ({ url: 'https://ferries.example/fares', title: 'Ferries', html: '<p>96 euro</p>' }),
    forms: { wasHeld: false, hold: (on: boolean) => void holds.push(on) },
    use: {
      controls: async () => ({ controls, besides: [], cut: [] }),
      fill: async (id: string, value: string) => {
        steps.push(id);
        controls = controls.map((one) => (one.id === id ? { ...one, now: value } : one));
        await hold.fill();
        return null;
      },
      press: async (id: string) => (steps.push(id), null),
      quiet: async () => undefined,
      mark: async () => undefined,
    },
  };
  const waits: (WebTabNeed | null)[] = [];
  const order = { chat: 'a', pass: null, controls: true as const, use: { fill: [{ control: 'c2', value: '2027-07-04' }], press: 'c3', free: { own: () => true, take: () => true } }, opened: () => undefined, waits: (need: WebTabNeed | null) => void waits.push(need) };
  const states: string[] = [];
  const reading = new Reading(page as never, order, {
    state: (state) => void states.push(state),
    free: async () => undefined,
    closed: async () => null,
    isHis: async () => options.his === true,
    mustAsk: async () => false,
    allow: async () => undefined,
    used: async () => undefined,
  });
  return { reading, steps, holds, states, hold, needed: (kind: string) => vi.waitFor(() => expect(reading.need?.kind).toBe(kind)) };
}

describe('working with the page that stands there', () => {
  it('lets a search go unasked, and tells the model no text that stands in a field', async () => {
    expect(await using().reading.run()).toMatchObject({ kind: 'page', did: { filled: [{ label: 'Date', value: '2027-07-04' }], pressed: 'Show sailings' } });
    const all = using({ fields: ['c1', 'c2', 'c3'] });
    const read = all.reading.run();
    await all.needed('send');
    expect(all.states.at(-1)).toBe('asking');
    all.reading.answer('continue');
    const { controls } = (await read) as unknown as { controls: { label: string; now?: string }[] };
    expect(controls.map(({ label, now }) => [label, now])).toEqual([['Name', undefined], ['Date', '2027-07-04'], ['Show sailings', undefined]]);
  });

  it('asks about the same search where he may be signed in', async () => {
    const at = using({ his: true });
    const read = at.reading.run();
    await at.needed('send');
    at.reading.answer('skip');
    expect(await read).toEqual({ kind: 'denied' });
    expect(at.steps).toEqual([]);
  });

  it('lets out what he sends himself once he takes the page during a search', async () => {
    const at = using();
    at.hold.fill = () => new Promise(() => undefined);
    void at.reading.run();
    await vi.waitFor(() => expect(at.steps).toEqual(['c2']));
    expect(at.holds.at(-1)).toBe(true);
    at.reading.takeOver();
    expect(at.holds.at(-1)).toBe(false);
  });

  it('stops before the next step once he presses in the page, also after his yes', async () => {
    const at = using({ his: true });
    const read = at.reading.run();
    await at.needed('send');
    let filled = (): void => undefined;
    at.hold.fill = () => new Promise((resolve) => (filled = resolve));
    at.reading.answer('continue');
    await vi.waitFor(() => expect(at.steps).toEqual(['c2']));
    at.reading.takeOver();
    await at.needed('taken');
    filled();
    at.reading.answer('continue');
    expect(await read).toMatchObject({ kind: 'page', did: { fault: { why: 'taken' } } });
    expect(at.steps).toEqual(['c2']);
  });
});
