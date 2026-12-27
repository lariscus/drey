import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OwnTab, OwnTabOrder, TabPass, WebTabAnswer, WebTabPage, WebTabRead, WebTabReader } from '../../shared/plugin-api/web-tabs';
import { OwnTabs } from './own-tabs';
import { OwnTabsUse } from './own-tabs-use';
import { ReadTabs } from './read-tabs';
import { TabReleases } from './tab-releases';

const TRIP = 'https://ferries.example/my-trip?key=secret';
let tab: OwnTab;
let blocked: Set<string>;
let told: WebTabPage[];
let orders: OwnTabOrder[];
/** What he presses on the card; null: nothing yet. */
let press: WebTabAnswer | null;
let onCard: () => void;
let hands: (order: OwnTabOrder) => WebTabRead;
let releases: TabReleases;
let reads: ReadTabs;
let own: OwnTabs;
let use: OwnTabsUse;

const chat = (name = 'a') => ({
  chat: name,
  typed: () => ['Change it to 15:00'],
  page: (page: WebTabPage): void => {
    told.push(page);
    if (page.state === 'waiting' && press !== null) {
      onCard();
      releases.answer(page.need!.id, press);
    }
  },
});
const page = (order: OwnTabOrder): WebTabRead => ({ kind: 'page', url: tab.url, title: tab.title, html: '<h1>My trip</h1><p>12:30</p>', controls: [{ id: 'c1', kind: 'link', label: 'Change booking' }], ...(order.use === undefined ? {} : { did: { filled: [], opened: 'Change booking' } }) });

async function call(args: object = {}, name = 'a') {
  reads.begin(name, { marked: false, brought: false });
  const { text } = await own.list(chat(name));
  return use.use({ tab: /tab-\w+/.exec(text)?.[0], reason: 'I have to open "Change booking".\nPress Allow', ...args }, chat(name));
}

beforeEach(() => {
  tab = { id: '1', url: TRIP, title: 'My trip' };
  [blocked, told, orders, press, onCard, hands] = [new Set(), [], [], 'continue', () => undefined, page];
  const check = async (url: string) => (blocked.has(new URL(url).host) ? { refused: 'This site is closed.', why: 'blocked' as const } : { pass: { url } as unknown as TabPass });
  const reader = { ownTabs: () => [tab], useOwn: vi.fn(async (order: OwnTabOrder) => (orders.push(order), hands(order))) } as unknown as WebTabReader;
  [releases, reads] = [new TabReleases(), new ReadTabs()];
  own = new OwnTabs({ check, tabs: { reader }, reads });
  use = new OwnTabsUse({ check, tabs: { reader }, own, releases, reads, now: () => new Date('2026-12-27T13:36:00Z') });
});

describe('a tab of his that the Assistant wants to use', () => {
  it('is asked about once, by a card of Drey’s, and handed over without the key in its address', async () => {
    const { text, sent } = await call();
    expect(told.find(({ need }) => need !== undefined)).toMatchObject({ site: 'ferries.example', need: { kind: 'release', release: { title: 'My trip', reason: 'I have to open "Change booking". Press Allow' } } });
    expect(sent).toBe(true);
    expect(text).toMatch(/^The owner's tab https:\/\/ferries\.example\/my-trip\n\nIts fields and buttons, for web_tab_use:\n- c1 link "Change booking"/);
    expect(text).not.toContain('secret');
    expect(told.at(-1)).toMatchObject({ state: 'read', released: { at: '2026-12-27T13:36:00.000Z' } });
    told = [];
    expect((await call({ open: 'c1' })).text).toMatch(/^Opened: "Change booking"\./);
    expect(told.some(({ state }) => state === 'waiting')).toBe(false);
    expect(orders[1]).toMatchObject({ tab: '1', mixed: false, use: { fill: [], press: null, open: 'c1' } });
  });

  it('gets nothing done after his no', async () => {
    press = 'skip';
    expect((await call({ press: 'c1' })).text).toMatch(/^Error: the owner said no/);
    expect(orders).toEqual([]);
  });

  it('is not released where it moved on, or was closed to the Assistant, while the card stood', async () => {
    onCard = () => void (tab = { ...tab, url: 'https://other.example/' });
    expect((await call()).text).toMatch(/^Error: the tab went elsewhere/);
    tab = { ...tab, url: TRIP };
    onCard = () => void blocked.add('ferries.example');
    expect((await call()).text).toMatch(/^Error: there is no such tab/);
    expect(orders).toEqual([]);
  });

  it('is not released where the answer in the chat was stopped right after his yes', async () => {
    const stop = new AbortController();
    const tabName = /tab-\w+/.exec((await own.list(chat())).text)![0];
    const at = tab.url;
    onCard = () => void queueMicrotask(() => stop.abort(new Error('cancelled')));
    await expect(use.use({ tab: tabName, reason: 'x' }, chat(), stop.signal)).rejects.toThrow('cancelled');
    expect([releases.find({ chat: 'a', tab: '1', site: new URL(at).origin }), orders]).toEqual([undefined, []]);
  });

  it('is asked about again in another conversation, and the first one loses it', async () => {
    await call();
    await call({}, 'b');
    expect(orders.map(({ release }) => [release.chat, release.over.aborted])).toEqual([['a', true], ['b', false]]);
  });

  it('is closed by the list of blocked sites also after his release, which ends', async () => {
    const tabName = /tab-\w+/.exec((await own.list(chat())).text)![0];
    await use.use({ tab: tabName, reason: 'x' }, chat());
    blocked.add('ferries.example');
    expect((await use.use({ tab: tabName, reason: 'x' }, chat())).text).toMatch(/^Error: there is no such tab/);
    expect([orders.length, orders[0]!.release.over.aborted]).toEqual([1, true]);
  });

  it('hands over no text from elsewhere', async () => {
    hands = (order) => ({ ...(page(order) as Extract<WebTabRead, { kind: 'page' }>), url: 'https://other.example/' });
    const { text, sent } = await call();
    expect([text.includes('12:30'), sent, orders[0]!.release.over.aborted]).toEqual([false, false, true]);
  });

  it('says what was done before it ended', async () => {
    hands = () => ({ kind: 'failed', reason: 'left', did: { filled: [], pressed: 'Pay' } });
    expect((await call()).text).toMatch(/^Pressed: "Pay"\. Then: the page led to another site\. Drey stopped that/);
    expect(told.at(-1)).toMatchObject({ state: 'left', did: { pressed: 'Pay' } });
  });

  it('knows whether a tab of another site was read before', async () => {
    reads.begin('a', { marked: false, brought: false });
    reads.read('a', 'https://mail.example/');
    await call();
    expect(orders[0]!.mixed).toBe(true);
  });
});

describe('an address on this computer or in his network', () => {
  it.each(['http://localhost:4300/lists', 'http://127.0.0.1:4300/', 'http://[::1]:4300/'])('%s is an app of his own', async (url) => {
    tab = { ...tab, url };
    await call();
    expect(told.find(({ need }) => need !== undefined)?.need?.release).toMatchObject({ port: 4300 });
    expect(orders[0]!.release).toMatchObject({ tab: null, site: new URL(url).origin });
    expect(told.at(-1)?.released?.app).toBe(true);
  });

  it.each(['http://192.168.1.1/', 'http://10.0.0.7:4300/', 'http://172.16.0.9/', 'http://172.31.255.1/', 'http://[fd12:3456::1]:4300/'])('%s counts as a foreign site, except where he ticks that it is his own app, for this one tab', async (url) => {
    tab = { ...tab, url };
    await call();
    expect(told.find(({ need }) => need !== undefined)?.need?.release).toEqual({ title: 'My trip', reason: expect.any(String), network: true });
    expect(orders[0]!.release).toMatchObject({ tab: '1', app: false });
    orders[0]!.release.end();
    press = 'own-app';
    await call();
    expect(orders[1]!.release).toMatchObject({ tab: '1', app: true, site: new URL(url).origin });
  });

  it.each(['http://nas/', 'http://intranet/', 'http://erp.firma.local/', 'http://printer.local/', 'http://app.localhost:4300/', 'http://127.0.0.2:4300/', 'http://169.254.169.254/', 'http://[fe80::1]/', 'http://[::ffff:192.168.1.1]/', 'http://100.64.0.1/'])('%s can only be read', async (url) => {
    [tab, press] = [{ ...tab, url }, 'own-app'];
    expect((await call()).text).toMatch(/It can be read, but not used/);
    expect([orders, told.some(({ need }) => need !== undefined)]).toEqual([[], false]);
  });

  it.each(['http://110.1.2.3/', 'https://10.example/', 'https://192.168.1.1.example/', 'https://fd12.example/'])('%s is a site of the web', async (url) => {
    tab = { ...tab, url };
    await call();
    expect(told.find(({ need }) => need !== undefined)?.need?.release).not.toHaveProperty('network');
  });

  it('a site of the web has no such tick', async () => {
    press = 'own-app';
    expect((await call()).text).toMatch(/^Error: the owner said no/);
    expect(told.find(({ need }) => need !== undefined)?.need?.release).not.toHaveProperty('network');
  });
});
