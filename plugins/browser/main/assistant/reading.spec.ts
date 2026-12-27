import { describe, expect, it, vi } from 'vitest';
import type { SitePass, WebTabNeed, WebTabRead } from '../../../../shared/plugin-api/web-tabs';
import type { PageFacts } from './needs-you';
import { Reading } from './reading';

/** One page of the Assistant without a browser: what it answers is set by the test. */

const FINE: PageFacts = { status: 200, frames: [], text: 1500, password: false };
const CHECK: PageFacts = { status: 200, frames: ['https://challenges.cloudflare.com/x'], text: 20, password: false };
const pass = { url: 'https://ferries.example/fares', addresses: ['93.184.216.34'] } as unknown as SitePass;

function reading(facts: PageFacts[], options: { asked?: boolean; signedIn?: string[] } = {}) {
  const signedIn = new Set(options.signedIn);
  const used: string[] = [];
  const page = {
    visits: 1,
    forms: { wasHeld: false, hold: () => undefined },
    contents: { getURL: () => 'https://ferries.example/fares', getTitle: () => 'Norderwiek Ferries', stop: vi.fn() },
    load: vi.fn(async (): Promise<'loaded' | 'late' | { failed: string }> => 'loaded'),
    take: vi.fn(async () => undefined),
    letGo: vi.fn(async () => undefined),
    settled: vi.fn(async () => undefined),
    facts: vi.fn(async () => (facts.length > 1 ? facts.shift()! : facts[0]!)),
    html: vi.fn(async () => ({ url: 'https://ferries.example/fares', title: 'Norderwiek Ferries', html: '<body>96 euro</body>' })),
  };
  const waits: (WebTabNeed | null)[] = [];
  const states: string[] = [];
  const order = { chat: 'chats/a.md', pass: options.asked === true ? null : pass, opened: vi.fn(), waits: (need: WebTabNeed | null) => void waits.push(need) };
  const made = new Reading(page as never, order, {
    state: (state) => void states.push(state),
    free: async () => undefined,
    closed: async () => null,
    isHis: async (address) => signedIn.has(address),
    mustAsk: async (address) => signedIn.has(address),
    allow: async (address) => void signedIn.delete(address),
    used: async (address) => void used.push(address),
  });
  return { page, used, waits, states, order, reading: made, needed: () => vi.waitFor(() => expect(made.need).not.toBeNull()) };
}

const TEXT = { kind: 'page', url: 'https://ferries.example/fares', title: 'Norderwiek Ferries', html: '<body>96 euro</body>' };

describe('Reading', () => {
  it('loads the page, says that it is there and takes its text; then it lets go of it', async () => {
    const at = reading([FINE]);
    expect(await at.reading.run()).toEqual(TEXT);
    expect(at.page.load).toHaveBeenCalledExactlyOnceWith('https://ferries.example/fares');
    expect(at.order.opened).toHaveBeenNthCalledWith(1, { url: 'https://ferries.example/fares', title: '' });
    expect(at.order.opened).toHaveBeenLastCalledWith({ url: 'https://ferries.example/fares', title: 'Norderwiek Ferries' });
    expect(at.page.letGo).toHaveBeenCalled();
    expect(at.states).toEqual(['reading']);
  });

  it('waits at a check with nothing attached, looks again after Continue, and stays while the check is there', async () => {
    const at = reading([CHECK, CHECK, FINE]);
    const read = at.reading.run();
    await at.needed();
    const first = at.reading.need!;
    expect(first.kind).toBe('check');
    expect(at.page.letGo).toHaveBeenCalledTimes(1);
    expect(at.page.html).not.toHaveBeenCalled();
    expect(at.reading.answer('continue')).toBe(true);
    await vi.waitFor(() => expect(at.reading.need?.id).not.toBe(first.id));
    await at.needed();
    at.reading.answer('continue');
    expect(await read).toEqual(TEXT);
    expect(at.states).toEqual(['reading', 'waiting', 'reading', 'waiting', 'reading']);
    expect(at.waits.at(-1)).toBeNull();
  });

  it('gives the page up when he goes on without it', async () => {
    const at = reading([CHECK]);
    const read = at.reading.run();
    await at.needed();
    at.reading.answer('skip');
    expect(await read).toEqual({ kind: 'skipped' });
    expect(at.page.html).not.toHaveBeenCalled();
    expect(at.reading.answer('continue')).toBe(false);
  });

  it('asks a site that refused once more after Continue, unless he went on there himself', async () => {
    const refused = { ...FINE, status: 403 };
    const same = reading([refused, FINE]);
    const read = same.reading.run();
    await same.needed();
    same.reading.answer('continue');
    expect(await read).toEqual(TEXT);
    expect(same.page.load).toHaveBeenLastCalledWith(null);

    const moved = reading([refused, FINE]);
    const other = moved.reading.run();
    await moved.needed();
    moved.page.visits = 2;
    moved.reading.answer('continue');
    await other;
    expect(moved.page.load).toHaveBeenCalledTimes(1);
  });

  it('stops at once when he uses the page, and takes no text until he says so', async () => {
    const at = reading([FINE]);
    let settle = (): void => undefined;
    at.page.settled.mockImplementationOnce(() => new Promise<undefined>((resolve) => (settle = () => resolve(undefined))));
    const read = at.reading.run();
    await vi.waitFor(() => expect(at.page.settled).toHaveBeenCalled());
    at.reading.takeOver();
    await at.needed();
    expect(at.reading.need?.kind).toBe('taken');
    settle();
    at.reading.takeOver(); // his own work at the card changes nothing
    at.reading.answer('continue');
    expect(await read).toEqual(TEXT);
  });

  it('loads the asked page after Continue when he used the one before it', async () => {
    const at = reading([FINE]);
    at.page.load.mockImplementationOnce(() => new Promise(() => undefined));
    const read = at.reading.run();
    await vi.waitFor(() => expect(at.page.load).toHaveBeenCalled());
    at.reading.takeOver();
    await at.needed();
    expect(at.reading.need?.kind).toBe('taken');
    at.reading.answer('continue');
    expect(await read).toEqual(TEXT);
    expect(at.page.load.mock.calls).toEqual([[pass.url], [pass.url]]);
  });

  it('asks before it loads a page where he may be signed in, and leaves it out when he says so', async () => {
    const at = reading([FINE], { signedIn: [pass.url] });
    const read = at.reading.run();
    await at.needed();
    expect(at.reading.need?.kind).toBe('signed-in');
    expect(at.page.load).not.toHaveBeenCalled();
    at.reading.answer('continue');
    expect(await read).toEqual(TEXT);
    expect(at.used).toEqual([]);

    const left = reading([FINE], { signedIn: [pass.url] });
    const skipped = left.reading.run();
    await left.needed();
    left.reading.answer('skip');
    expect(await skipped).toEqual({ kind: 'skipped' });
    expect(left.page.load).not.toHaveBeenCalled();
  });

  it('gives no text of a site he may be signed in to where another address led there', async () => {
    const mail = 'https://mail.example/inbox';
    const at = reading([FINE], { signedIn: [mail] });
    at.page.html.mockResolvedValue({ url: mail, title: 'Inbox', html: '<body>private</body>' });
    const read = at.reading.run();
    await at.needed();
    expect(at.reading.need?.kind).toBe('signed-in');
    at.reading.answer('skip');
    expect(await read).toEqual({ kind: 'skipped' });
  });

  it('remembers where he did what a page asked, also where that led him', async () => {
    const at = reading([CHECK, FINE]);
    const read = at.reading.run();
    await at.needed();
    at.page.contents.getURL = () => 'https://ferries.example/start';
    at.reading.answer('continue');
    await read;
    expect(at.used).toEqual(['https://ferries.example/fares', 'https://ferries.example/start']);
  });

  it('waits at once where the model cannot go on, without loading anything', async () => {
    const at = reading([FINE], { asked: true });
    const read = at.reading.run();
    await at.needed();
    expect(at.reading.need?.kind).toBe('asked');
    at.reading.answer('continue');
    expect(await read).toEqual(TEXT);
    expect(at.page.load).not.toHaveBeenCalled();
  });

  it.each([['stopped', { kind: 'stopped' }], ['closed', { kind: 'closed' }], [{ failed: 'gate' }, { kind: 'failed', reason: 'gate' }]] as const)(
    'ends while it waits: %j',
    async (how, said) => {
      const at = reading([CHECK]);
      const read = at.reading.run();
      await at.needed();
      at.reading.end(how);
      expect(await read).toEqual(said as WebTabRead);
      expect(at.waits.at(-1)).toBeNull();
      expect(at.reading.need).toBeNull();
    },
  );

  it('rejects when the answer in the chat is stopped', async () => {
    const at = reading([CHECK]);
    const read = at.reading.run();
    await at.needed();
    at.reading.end('cancelled');
    await expect(read).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('says why a page did not load, and reads one that came late as far as it is', async () => {
    const gone = reading([FINE]);
    gone.page.load.mockResolvedValueOnce({ failed: 'ERR_CONNECTION_REFUSED' });
    expect(await gone.reading.run()).toEqual({ kind: 'failed', reason: 'ERR_CONNECTION_REFUSED' });
    const late = reading([FINE]);
    late.page.load.mockResolvedValueOnce('late');
    expect(await late.reading.run()).toEqual(TEXT);
    const empty = reading([{ ...FINE, text: 0 }]);
    empty.page.load.mockResolvedValueOnce('late');
    expect(await empty.reading.run()).toEqual({ kind: 'failed', reason: 'late' });
  });
});
