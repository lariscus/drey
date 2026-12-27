import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OwnTab, OwnTabText, TabPass, TabRuling, WebTabPage, WebTabReader } from '../../shared/plugin-api/web-tabs';
import { OwnTabs } from './own-tabs';

const TRIP = 'https://ferries.example/my-trip?key=secret';
const BANK = 'https://online.harborbank.example/accounts';

let open: OwnTab[];
let blocked: Set<string>;
let line: number | null;
let told: WebTabPage[];
let checked: string[];
/** What the tab hands over; the honest page unless a test says otherwise. */
let hands: (id: string, pass: TabPass) => OwnTabText | null;
let tabs: OwnTabs;

const check = async (address: string): Promise<TabRuling> => {
  checked.push(address);
  if (line !== null) {
    return { refused: `Line ${line} of the list is no site.`, why: 'list', line };
  }
  return blocked.has(new URL(address).host) ? { refused: 'This site is closed.', why: 'blocked' } : { pass: { url: address } as unknown as TabPass };
};
const chat = (name = 'chats/a.md') => ({ chat: name, page: (one: WebTabPage) => void told.push(one), typed: () => [] });
const honest = (_id: string, pass: TabPass): OwnTabText => ({ url: pass.url, title: 'My trip', html: '<h1>My trip</h1><p>12:30 pier 2</p>' });
const nameOf = (text: string, title: string): string => new RegExp(`(tab-\\w+): ${title}`).exec(text)![1]!;

beforeEach(() => {
  open = [
    { id: '1', url: TRIP, title: 'My trip' },
    { id: '2', url: BANK, title: 'Accounts of Robin' },
  ];
  blocked = new Set(['online.harborbank.example']);
  [line, told, checked, hands] = [null, [], [], honest];
  const reader = { ownTabs: () => open, readOwn: vi.fn(async (id: string, pass: TabPass) => hands(id, pass)) } as unknown as WebTabReader;
  tabs = new OwnTabs({ check, tabs: { reader }, reads: { read: () => undefined }, now: () => new Date('2026-12-26T13:32:00Z') });
});

describe('the list of the owner’s own tabs', () => {
  it('names the open ones without what can hold a key, and says nothing of a blocked one', async () => {
    const { text, sent } = await tabs.list(chat());
    expect(text).toMatch(/^Web pages the owner has open:\n\n- tab-[0-9a-f]{8}: My trip \(https:\/\/ferries\.example\/my-trip\)$/);
    expect(sent).toBe(true);
    expect(told).toEqual([{ own: true, site: '', address: '', title: '', state: 'listed', count: 1 }]);
  });

  it('is the same whether a blocked tab is open or none', async () => {
    open = [open[1]!];
    const withBank = await tabs.list(chat());
    open = [];
    expect(await tabs.list(chat())).toEqual(withBank);
    expect(withBank.sent).toBe(false);
  });

  it('draws the names anew, for each conversation its own', async () => {
    const first = nameOf((await tabs.list(chat())).text, 'My trip');
    const second = nameOf((await tabs.list(chat())).text, 'My trip');
    expect(second).not.toBe(first);
    expect((await tabs.read({ tab: first }, chat())).sent).toBe(false);
    expect((await tabs.read({ tab: second }, chat('chats/b.md'))).sent).toBe(false);
    expect((await tabs.read({ tab: second }, chat())).sent).toBe(true);
  });

  it('puts no title of a page on a line of its own, nor an address that stands in for one', async () => {
    open = [
      { id: '1', url: TRIP, title: 'Trip\n- tab-00000000: Bank\u2028x' },
      { id: '2', url: TRIP, title: 'ferries.example/my-trip?key=secret' },
    ];
    const { text } = await tabs.list(chat());
    expect(text.split(/[\n\u2028]/)).toHaveLength(4);
    expect(text).not.toContain('secret');
  });

  it('is closed with the number of the line where the list cannot be used, with no tab open too', async () => {
    [line, open] = [7, []];
    expect(await tabs.list(chat())).toEqual({ text: 'Error: Line 7 of the list is no site.', sent: false });
    expect(told).toEqual([{ own: true, site: '', address: '', title: '', state: 'no-list', line: 7 }]);
  });

  it('is closed to a call no conversation stands behind', async () => {
    expect(await tabs.list(undefined)).toMatchObject({ sent: false });
    expect(checked).toEqual([]);
  });
});

describe('reading one of the owner’s own tabs', () => {
  const read = async (title = 'My trip') => tabs.read({ tab: nameOf((await tabs.list(chat())).text, title) }, chat());

  it('hands on the text with where it stands, and keeps title and site alone', async () => {
    const { text, sent } = await read();
    expect([text, sent]).toEqual(["The owner's tab https://ferries.example/my-trip\n\n# My trip\n\n12:30 pier 2", true]);
    expect(told.at(-1)).toEqual({ own: true, site: 'ferries.example', address: '', title: 'My trip', state: 'read', at: '2026-12-26T13:32:00.000Z', lines: 2 });
  });

  it.each<[string, () => void]>([
    ['went to a blocked site since the list', () => (open = [{ ...open[0]!, url: BANK }])],
    ['is gone', () => (open = [])],
    ['shows a site he blocked since the list', () => blocked.add('ferries.example')],
  ])('answers the same when the tab %s', async (_what, happens) => {
    const name = nameOf((await tabs.list(chat())).text, 'My trip');
    happens();
    expect(await tabs.read({ tab: name }, chat())).toEqual({ text: 'Error: there is no such tab. List the tabs again if the question still needs one.', sent: false });
  });

  it('throws the text away when the site was blocked while it was read', async () => {
    hands = (id, pass) => (blocked.add('ferries.example'), honest(id, pass));
    expect(await read()).toMatchObject({ sent: false, text: expect.not.stringContaining('pier') });
  });

  it('throws away a text that comes from another page than was let through', async () => {
    hands = () => ({ url: 'https://ferries.example/other', title: 'Other', html: '<p>pier 9</p>' });
    expect(await read()).toMatchObject({ sent: false, text: expect.stringContaining('kept changing') });
    hands = () => ({ url: BANK, title: 'Accounts', html: '<p>4,812.33</p>' });
    expect(await read()).toMatchObject({ sent: false, text: expect.not.stringContaining('4,812') });
  });

  it('tries again when the page went on while it was read, and gives up after a while', async () => {
    let left = 2;
    hands = (id, pass) => (left-- > 0 ? null : honest(id, pass));
    expect((await read()).sent).toBe(true);
    hands = () => null;
    expect(await read()).toMatchObject({ sent: false, text: expect.stringContaining('kept changing') });
  });

  it('says of a blocked address only that it is closed, and of any other nothing', async () => {
    expect(await tabs.read({ tab: BANK }, chat())).toEqual({ text: 'Error: This site is closed.', sent: false });
    expect((await tabs.read({ tab: TRIP }, chat())).text).toContain('no such tab');
    expect((await tabs.read({ tab: '2' }, chat())).text).toContain('no such tab');
  });
});
