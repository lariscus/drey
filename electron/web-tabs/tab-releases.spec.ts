import { describe, expect, it } from 'vitest';
import type { WebTabNeed } from '../../shared/plugin-api/web-tabs';
import { TabReleases } from './tab-releases';

const SITE = 'https://ferries.example';
const one = { chat: 'a', tab: '1', site: SITE, app: false, everyTab: false };
const app = { chat: 'a', tab: '1', site: 'http://localhost:4300', app: true, everyTab: true };
const ask = { title: 'My trip', reason: 'x' };

describe('a release', () => {
  it('comes from one press on its card, and a second press finds none', async () => {
    const releases = new TabReleases();
    const needs: (WebTabNeed | null)[] = [];
    const asked = releases.ask(ask, (need) => needs.push(need), new AbortController().signal);
    const { id } = needs[0]!;
    expect(needs[0]).toMatchObject({ kind: 'release', release: ask });
    expect([releases.answer('other', 'continue'), releases.answer(id, 'continue'), releases.answer(id, 'continue')]).toEqual([false, true, false]);
    expect(await asked).toBe('continue');
    expect(needs.at(-1)).toBeNull();
  });

  it('is not given by his no, and the card goes with the answer it stands in', async () => {
    const releases = new TabReleases();
    let id = '';
    const waits = (need: WebTabNeed | null): void => void (id = need?.id ?? id);
    const no = releases.ask(ask, waits, new AbortController().signal);
    releases.answer(id, 'skip');
    expect(await no).toBe('skip');
    const over = new AbortController();
    const ended = releases.ask(ask, waits, over.signal);
    over.abort(new Error('cancelled'));
    await expect(ended).rejects.toThrow('cancelled');
    expect(releases.answer(id, 'continue')).toBe(false);
  });

  it('takes the tick of an own app only from the card that has it', async () => {
    const releases = new TabReleases();
    const said = async (more: object): Promise<string> => {
      let id = '';
      const asked = releases.ask({ ...ask, ...more }, (need) => void (id = need?.id ?? id), new AbortController().signal);
      releases.answer(id, 'own-app');
      return asked;
    };
    expect([await said({ network: true }), await said({}), await said({ port: 4300 })]).toEqual(['own-app', 'skip', 'skip']);
  });

  it('holds for one conversation, tab and origin', () => {
    const releases = new TabReleases();
    const given = releases.give(one);
    expect(releases.find(one)).toBe(given);
    for (const other of [{ chat: 'b' }, { tab: '2' }, { site: `${SITE}:8443` }, { site: 'http://ferries.example' }]) {
      expect(releases.find({ ...one, ...other }), JSON.stringify(other)).toBeUndefined();
    }
    given.end();
    expect([given.over.aborted, releases.find(one)]).toEqual([true, undefined]);
  });

  it('holds for every tab of an app of his, but not for the same computer under another name or port', () => {
    const releases = new TabReleases();
    releases.give(app);
    expect(releases.find({ ...app, tab: '2' })).toBeDefined();
    expect(['http://127.0.0.1:4300', 'http://localhost:4301', 'https://localhost:4300'].map((site) => releases.find({ ...app, site }))).toEqual([undefined, undefined, undefined]);
  });

  it('holds for the one tab of an app in his network', () => {
    const releases = new TabReleases();
    const lan = { chat: 'a', tab: '1', site: 'http://192.168.1.20:4300', app: true, everyTab: false };
    expect(releases.give(lan)).toMatchObject({ tab: '1', app: true });
    expect(releases.find({ ...lan, tab: '2' })).toBeUndefined();
  });

  it('for a number of his network ends once this computer is in another one, or woke up; no other does', () => {
    let network = 'WLAN 192.168.1.7';
    const releases = new TabReleases(() => network);
    const lan = { ...one, site: 'http://192.168.1.20:4300' };
    const web = releases.give({ ...one, tab: '2' });
    const first = releases.give(lan);
    expect(releases.find(lan)).toBe(first);
    network = 'WLAN 192.168.1.9';
    expect([releases.find(lan), first.over.aborted]).toEqual([undefined, true]);
    const again = releases.give(lan);
    releases.networkOver();
    expect([again.over.aborted, web.over.aborted]).toEqual([true, false]);
  });

  it('ends with its chat, or with the folder of chats, and with no other', () => {
    const releases = new TabReleases();
    const given = ['chats/a.md', 'chats/old/b.md', 'chats/a.md2'].map((chat, at) => releases.give({ ...one, chat, tab: String(at) }));
    releases.chatOver('chats/a.md');
    expect(given.map(({ over }) => over.aborted)).toEqual([true, false, false]);
    releases.chatOver('chats/old');
    expect(given.map(({ over }) => over.aborted)).toEqual([true, true, false]);
  });

  it('ends when another conversation gets the tab, and when the site is closed', () => {
    const releases = new TabReleases();
    const [first, his] = [releases.give(one), releases.give(app)];
    releases.give({ ...one, chat: 'b' });
    expect([first.over.aborted, his.over.aborted]).toEqual([true, false]);
    const last = releases.give({ ...app, chat: 'b', tab: '3' });
    expect(his.over.aborted).toBe(true);
    releases.close('9', app.site);
    expect(last.over.aborted).toBe(true);
  });
});
