import type { WebContents } from 'electron';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SitePass, WebTabNeed, WebTabOrder, WebTabRead } from '../../../../shared/plugin-api/web-tabs.js';

/** What the network of the tabs does here: open or not, and how often it was closed. */
const network = { opens: true, closed: 0, cleared: 0, why: null as string | null, atProxy: null as string | null, windows: false, died: (): void => undefined };
/** The page answers when the test says so. */
const loads: { url: string; done: () => void }[] = [];

vi.mock('./tab-network.js', () => ({
  ASSISTANT_PARTITION: 'persist:assistant-tabs',
  TabNetwork: class {
    constructor(_check: unknown, died: () => void) {
      network.died = died;
    }
    get isOpen(): boolean {
      return network.opens;
    }
    open = (): Promise<boolean> => Promise.resolve(network.opens);
    close = (): Promise<void> => (network.closed++, Promise.resolve());
    clear = (): Promise<void> => (network.cleared++, Promise.resolve());
    closedBecause = (): Promise<string | null> => Promise.resolve(network.why);
    cookiesOf = (): Promise<never[]> => Promise.resolve([]);
    wantedWindowsLogin = (): boolean => network.windows;
    stoppedAtProxy = (): string | null => network.atProxy;
  },
}));
vi.mock('./tab-page.js', () => ({
  TabPage: class {
    visits = 0;
    use = { usedInFrame: () => undefined, isWorking: false, isOwnPress: () => false, isLeading: false, controls: () => Promise.resolve({ controls: [{ id: 'c1', kind: 'button', label: 'Pay', now: '', form: null, off: false, secret: false, posts: false }], besides: [], cut: [] }), mark: () => Promise.resolve(), press: () => Promise.reject(new Error('pressed')) };
    forms = { stops: () => false };
    constructor(readonly contents: unknown) {}
    load = (url: string): Promise<string> => new Promise((resolve) => loads.push({ url, done: () => resolve('loaded') }));
    take = (): Promise<void> => Promise.resolve();
    letGo = (): Promise<void> => Promise.resolve();
    settled = (): Promise<void> => Promise.resolve();
    facts = (): Promise<object> => Promise.resolve({ status: 200, frames: [], text: 2000, password: false });
    html = (): Promise<object> => Promise.resolve({ url: 'https://ferries.example/', title: 'Fares', html: '<p>Fares</p>' });
  },
}));

const { AssistantTabs } = await import('./assistant-tabs.js');

type Input = (event: unknown, input: { type: string }) => void;
let tabs: InstanceType<typeof AssistantTabs>;
let inputs: Map<string, Input>;
const closed: string[] = [];
let used: readonly string[] = [];
const failed: string[] = [];

beforeEach(() => {
  Object.assign(network, { opens: true, closed: 0, cleared: 0, why: null, atProxy: null, windows: false });
  [loads, closed, failed].forEach((list) => list.splice(0));
  used = [];
  inputs = new Map();
  tabs = new AssistantTabs(() => Promise.reject(new Error('not asked here')), {
    openTab: (tabId) => {
      const contents = { setAudioMuted: () => undefined, setWebRTCIPHandlingPolicy: () => undefined, stop: () => undefined, getURL: () => 'https://ferries.example/', getTitle: () => 'Fares', on: (_event: string, listener: Input) => inputs.set(tabId, listener) } as unknown as WebContents;
      tabs.opened(tabId, contents);
      return contents;
    },
    closeTab: (tabId) => {
      closed.push(tabId);
      tabs.closed(tabId);
    },
    state: () => undefined,
    failed: (tabId, _url, reason) => failed.push(`${tabId} ${reason}`),
    free: () => Promise.resolve(),
  }, { get: () => Promise.resolve(used), set: (sites) => ((used = sites), Promise.resolve()) });
});

const order = (chat: string, url: string | null = 'https://ferries.example/'): WebTabOrder => ({ chat, pass: url === null ? null : ({ url, addresses: [] } as unknown as SitePass), opened: () => undefined, waits: () => undefined });
const read = (chat: string, signal = new AbortController().signal): Promise<WebTabRead> => tabs.read(order(chat), signal);

/** Reads one page to its end and says in which tab. Asked whether it may use the site, he says yes. */
async function readIn(chat: string): Promise<string> {
  const before = loads.length;
  const waits = (need: WebTabNeed | null): void => void (need !== null && setTimeout(() => tabs.answer(need.id, 'continue')));
  const reading = tabs.read({ ...order(chat), waits }, new AbortController().signal);
  await vi.waitFor(() => expect(loads.length).toBe(before + 1));
  const tabId = [...inputs.keys()].find((id) => tabs.isAtWork(id))!;
  loads.at(-1)!.done();
  expect((await reading).kind).toBe('page');
  return tabId;
}

describe('AssistantTabs', () => {
  it('reads the pages of one conversation in one tab, and keeps three at most', async () => {
    const first = await readIn('a');
    expect(await readIn('a')).toBe(first);
    const others = [await readIn('b'), await readIn('c')];
    expect(new Set([first, ...others]).size).toBe(3);
    expect([first, ...others]).toContain(await readIn('d'));
    expect(inputs.size).toBe(3);
  });

  it('leaves a tab alone that he used after the reading', async () => {
    const first = await readIn('a');
    inputs.get(first)!({}, { type: 'mouseDown' });
    expect(await readIn('a')).not.toBe(first);
  });

  it('asks in the next chat before it uses a site he pressed something in, and forgets that with Clear', async () => {
    const first = await readIn('a');
    inputs.get(first)!({}, { type: 'mouseMove' });
    expect(used).toEqual([]);
    inputs.get(first)!({}, { type: 'mouseDown' });
    await vi.waitFor(() => expect(used).toEqual(['ferries.example']));
    const needs: string[] = [];
    const asking = tabs.read({ ...order('b'), waits: (need) => void (need !== null && needs.push(need.id, need.kind)) }, new AbortController().signal);
    await vi.waitFor(() => expect(needs[1]).toBe('signed-in'));
    expect(loads).toHaveLength(1);
    expect(tabs.answer(needs[0]!, 'skip')).toBe(true);
    expect(await asking).toEqual({ kind: 'skipped' });
    await tabs.clear();
    expect(used).toEqual([]);
    await readIn('b');
  });

  it('takes no Continue of the toolbar for a yes to what would be sent', async () => {
    const tabId = await readIn('a');
    const needs: WebTabNeed[] = [];
    const check = vi.fn(() => Promise.resolve({ pass: {} } as never));
    Object.assign(tabs, { check });
    const using = tabs.read({ ...order('a', null), use: { fill: [], press: 'c1', free: { own: () => true, take: () => true } }, waits: (need) => void (need !== null && needs.push(need)) }, new AbortController().signal);
    await vi.waitFor(() => expect(needs[0]).toMatchObject({ kind: 'send', send: { fields: [], button: 'Pay' } }));
    tabs.goOn(tabId);
    expect(tabs.answer(needs[0]!.id, 'skip')).toBe(true);
    expect(await using).toEqual({ kind: 'denied' });
    check.mockResolvedValue({ refused: 'closed', why: 'blocked' } as never);
    expect(await tabs.read({ ...order('a', null), use: { fill: [], press: 'c1', free: null } }, new AbortController().signal)).toMatchObject({ kind: 'failed', reason: 'blocked' });
  });

  it('has nothing to go on in without a tab of that conversation', async () => {
    await readIn('a');
    expect(await tabs.read(order('b', null), new AbortController().signal)).toEqual({ kind: 'no-tab' });
  });

  it('reads nothing when the gate does not start', async () => {
    network.opens = false;
    expect(await read('a')).toEqual({ kind: 'failed', reason: 'gate' });
    expect(loads).toEqual([]);
  });

  it('ends its work when the gate dies, and says so in every tab', async () => {
    const quiet = await readIn('a');
    const reading = read('b');
    await vi.waitFor(() => expect(loads.length).toBe(2));
    network.opens = false;
    network.died();
    expect(await reading).toEqual({ kind: 'failed', reason: 'gate' });
    expect(failed).toHaveLength(2);
    expect(failed).toContain(`${quiet} gate`);
  });

  it('names what really kept a page away: the gate, the own network, the proxy of a company, then the browser', async () => {
    const why = (): Promise<string> => tabs.reasonOf('https://ferries.example/', 'ERR_TUNNEL_CONNECTION_FAILED');
    expect(await why()).toBe('ERR_TUNNEL_CONNECTION_FAILED');
    network.why = 'no-address';
    expect(await why()).toBe('ERR_NAME_NOT_RESOLVED');
    network.atProxy = 'refused';
    expect(await why()).toBe('proxy');
    network.atProxy = 'login';
    expect(await why()).toBe('proxy-login');
    network.why = 'local';
    expect(await why()).toBe('local');
    network.opens = false;
    expect(await why()).toBe('gate');
  });

  it('names a site that asks for the Windows login', async () => {
    network.windows = true;
    expect(await tabs.reasonOf('https://ferries.example/', 'ERR_BLOCKED_BY_CLIENT')).toBe('windows-login');
    expect(await tabs.reasonOf('https://ferries.example/', 'ERR_TIMED_OUT')).toBe('ERR_TIMED_OUT');
  });

  it('closes the network with the last tab, and Clear closes all and forgets', async () => {
    await readIn('a');
    await readIn('b');
    await tabs.clear();
    expect(closed).toHaveLength(2);
    expect(network.closed).toBeGreaterThan(0);
    expect(network.cleared).toBe(1);
  });

  it('is told by Stop and by a tab that is closed', async () => {
    const stopped = read('a');
    await vi.waitFor(() => expect(loads.length).toBe(1));
    const [tabId] = [...inputs.keys()];
    tabs.stop(tabId!);
    expect(await stopped).toEqual({ kind: 'stopped' });
    const shut = read('a');
    await vi.waitFor(() => expect(loads.length).toBe(2));
    tabs.closed(tabId!);
    expect(await shut).toEqual({ kind: 'closed' });
  });
});
