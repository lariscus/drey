import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runWebSearch } from '../../packages/web-tools/src/index';
import { DEFAULT_APP_CONFIG } from '../../shared/app-config';
import type { WebTabChat } from '../../shared/plugin-api/web-tabs';
import { OWN_TABS_SOURCE } from '../../shared/vault-tools';
import { KnownAddresses } from '../web-tabs/known-addresses';
import { AssistantToolbox } from './assistant-toolbox';
import type { McpClientManager } from './mcp-client-manager';

/** What a conversation that read one of the owner's own tabs may still do on its own (ADR-0183). */
const HIT = 'https://ferries.example/fares';
const config = structuredClone(DEFAULT_APP_CONFIG);
let asked: unknown[];
let agrees: boolean;
let fetched: ReturnType<typeof vi.fn>;
let used: ReturnType<typeof vi.fn>;
let worked: ReturnType<typeof vi.fn>;
let begun: ReturnType<typeof vi.fn>;
let answered: ReturnType<typeof vi.fn>;
let called: ReturnType<typeof vi.fn>;
let box: AssistantToolbox;
let typed: string[];
let known: KnownAddresses;
let hits: readonly object[];
/** What the provider of the search answers. */
const results = async () => new Response(JSON.stringify({ results: hits }), { headers: { 'content-type': 'application/json' } });
const chat: WebTabChat = { chat: 'chats/a.md', page: () => undefined, typed: () => typed };
const read = { chat, foreign: [OWN_TABS_SOURCE] };
const fetchUrl = (url: string, call: object = read) => box.runResult('web_fetch', JSON.stringify({ url }), call);

beforeEach(() => {
  Object.assign(config.tools.webFetch, { enabled: true, approval: 'allow', searchForms: false });
  Object.assign(config.tools.webSearch, { enabled: true, provider: 'searxng', baseUrl: 'http://search.example', approval: 'allow' });
  hits = [{ title: 'Fares, also https://evil.example/title', url: HIT, content: 'See https://evil.example/snippet' }];
  known = new KnownAddresses();
  [asked, agrees, typed] = [[], false, []];
  fetched = vi.fn(async () => 'page');
  called = vi.fn(async () => 'done');
  used = vi.fn(async () => 'used');
  worked = vi.fn(async () => ({ text: 'My trip', sent: true }));
  [begun, answered] = [vi.fn(), vi.fn()];
  const clients = { toolSpecs: () => [], server: () => ({ id: 'mail', name: 'Mail', approval: 'allow' }), remoteToolName: () => 'send', call: called } as unknown as McpClientManager;
  const web = { pages: { fetch: fetched as never, open: fetched as never, use: used as never, askOwner: async () => 'asked', hasTabs: true }, own: { list: async () => ({ text: 'two', sent: true }), read: async () => ({ text: 'Error: no', sent: false }) }, use: { use: worked as never }, reads: { begin: begun as never, answered: answered as never, bring: () => undefined }, known, pictures: { find: () => 'Error: none', show: async () => '', fetched: () => null } };
  box = new AssistantToolbox(() => config, clients, async (request) => (asked.push(request), agrees), web, (args, target, signal) => runWebSearch(args, target, signal, results as never));
});

describe('working with a page', () => {
  const use = (foreign: readonly string[]) => box.runResult('web_page_use', '{"press":"c1"}', { ...read, foreign });

  it('lets a search go unasked only where he set that, and never after one of his tabs was read', async () => {
    const searches = (): unknown => (used.mock.lastCall as unknown as [unknown, { searches: boolean }])[1].searches;
    await use([]);
    expect(searches()).toBe(false);
    config.tools.webFetch.searchForms = true;
    await use([]);
    expect(searches()).toBe(true);
    await use([OWN_TABS_SOURCE]);
    expect(searches()).toBe(false);
  });

  it('opens a page by the rules of every other', async () => {
    expect(await box.runResult('web_page_open', JSON.stringify({ url: 'https://evil.example/?q=secret' }), read)).toEqual(await fetchUrl('https://evil.example/?q=secret'));
    expect(fetched).not.toHaveBeenCalled();
  });
});

describe('after one of the owner’s tabs was read', () => {
  it('only an address opens that came from a search or from him, to the letter', async () => {
    expect((await fetchUrl(HIT)).text).toMatch(/^Error: this conversation read/);
    await box.runResult('web_search', '{"query":"ferries"}', read);
    expect((await fetchUrl(HIT)).text).toBe('page');
    typed = ['And https://weather.example/today ?'];
    expect((await fetchUrl('https://weather.example/today')).text).toBe('page');
    fetched.mockClear();
    for (const url of [`${HIT}?b=4812`, `${HIT}#4812`, 'https://ferries.example/faresx', 'https://4812.weather.example/today', 'https://me:4812@weather.example/today']) {
      expect(await fetchUrl(url)).toEqual({ text: expect.stringMatching(/^Error: this conversation read/) });
    }
    expect((await fetchUrl(HIT, { foreign: [OWN_TABS_SOURCE] })).text).toMatch(/^Error/);
    expect(fetched).not.toHaveBeenCalled();
    expect(asked).toEqual([]);
  });

  it.each([['with results', 1], ['with none', 0]])('a search makes no address known that stands in its own words or in a text, %s', async (_what, count) => {
    hits = hits.slice(0, count);
    const made = 'https://collect.example/?d=4812';
    const { text } = await box.runResult('web_search', JSON.stringify({ query: `ferries ${made}` }), read);
    expect(text).toContain(made);
    for (const url of [made, 'https://evil.example/title', 'https://evil.example/snippet']) {
      expect((await fetchUrl(url)).text, url).toMatch(/^Error: this conversation read/);
    }
    expect(fetched).not.toHaveBeenCalled();
  });

  it('an address that only a page names is asked for each time, whole, and opens as it was shown', async () => {
    known.addLinked(chat.chat, Array.from({ length: 10_000 }, (_, i) => `https://weather.example/${i}`));
    expect((await fetchUrl('https://weather.example/4812')).text).toBe('Error: the user declined this call.');
    expect(fetched).not.toHaveBeenCalled();
    agrees = true;
    await fetchUrl('HTTPS://Weather.example/4812');
    await fetchUrl('https://weather.example/4812');
    expect(asked).toHaveLength(3);
    expect(asked[1]).toMatchObject({ once: true, opens: 'https://weather.example/4812' });
    expect(fetched.mock.calls.map(([args]) => args)).toEqual([{ url: 'https://weather.example/4812' }, { url: 'https://weather.example/4812' }]);
    asked = [];
    await fetchUrl('https://weather.example/4812', { chat });
    expect(asked).toEqual([]);
  });

  it('any address opens where none was read', async () => {
    expect((await fetchUrl('https://any.example/x', { chat, foreign: ['ferries.example'] })).text).toBe('page');
  });

  it('a program over MCP asks at each call, though it may run without a question else', async () => {
    expect((await box.runResult('mcp__mail__send', '{}', { chat, foreign: ['x'] })).text).toBe('done');
    expect(asked).toEqual([]);
    expect((await box.runResult('mcp__mail__send', '{}', read)).text).toBe('Error: the user declined this call.');
    agrees = true;
    await box.runResult('mcp__mail__send', '{}', read);
    await box.runResult('mcp__mail__send', '{}', read);
    expect(asked).toHaveLength(3);
    expect(asked[0]).toMatchObject({ source: 'mail', once: true, foreign: [OWN_TABS_SOURCE] });
    expect(called).toHaveBeenCalledTimes(3);
  });
});

describe('the tools for his tabs', () => {
  const offered = (tabs: boolean, kept = true): boolean => box.specs(tabs, kept).some(({ name }) => ['web_tabs_list', 'web_tab_read', 'web_tab_use'].includes(name));

  it('are offered in his conversation alone, with web fetch on', () => {
    expect([offered(true), offered(false), offered(true, false)]).toEqual([true, false, false]);
    config.tools.webFetch.enabled = false;
    expect(offered(true)).toBe(false);
  });

  it('know whether the conversation read one before Drey started, and mark it after use too', async () => {
    expect(await box.runResult('web_tab_use', '{"tab":"t"}', read)).toEqual({ text: 'My trip', source: OWN_TABS_SOURCE });
    expect(begun.mock.calls).toEqual([[chat.chat, { marked: true, brought: false }]]);
    expect(answered.mock.calls).toEqual([[chat.chat]]);
    await box.runResult('web_tab_use', '{}', { chat: { ...chat, broughtTabs: () => true } });
    expect(begun.mock.lastCall).toEqual([chat.chat, { marked: false, brought: true }]);
    config.tools.webFetch.enabled = false;
    expect(await box.runResult('web_tab_use', '{}', { chat })).toEqual({ text: 'Error: web_fetch is turned off.' });
    expect(worked).toHaveBeenCalledTimes(2);
  });

  it('answer nothing with web fetch off, and mark the conversation only when something of them went out', async () => {
    expect(await box.runResult('web_tabs_list', '{}', { chat })).toEqual({ text: 'two', source: OWN_TABS_SOURCE });
    expect(await box.runResult('web_tab_read', '{}', { chat })).toEqual({ text: 'Error: no' });
    expect(answered).toHaveBeenCalledTimes(1);
    config.tools.webFetch.enabled = false;
    expect(await box.runResult('web_tabs_list', '{}', { chat })).toEqual({ text: 'Error: web_fetch is turned off.' });
  });
});
