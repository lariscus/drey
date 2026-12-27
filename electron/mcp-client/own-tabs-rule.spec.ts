import { beforeEach, describe, expect, it, vi } from 'vitest';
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
let called: ReturnType<typeof vi.fn>;
let box: AssistantToolbox;
let typed: string[];
const chat: WebTabChat = { chat: 'chats/a.md', page: () => undefined, typed: () => typed };
const read = { chat, foreign: [OWN_TABS_SOURCE] };
const fetchUrl = (url: string, call: object = read) => box.runResult('web_fetch', JSON.stringify({ url }), call);

beforeEach(() => {
  Object.assign(config.tools.webFetch, { enabled: true, approval: 'allow' });
  Object.assign(config.tools.webSearch, { enabled: true, provider: 'duckduckgo', approval: 'allow' });
  [asked, agrees, typed] = [[], false, []];
  fetched = vi.fn(async () => 'page');
  called = vi.fn(async () => 'done');
  const clients = { toolSpecs: () => [], server: () => ({ id: 'mail', name: 'Mail', approval: 'allow' }), remoteToolName: () => 'send', call: called } as unknown as McpClientManager;
  const web = { pages: { fetch: fetched as never, askOwner: async () => 'asked', hasTabs: true }, own: { list: async () => ({ text: 'two', sent: true }), read: async () => ({ text: 'Error: no', sent: false }) }, known: new KnownAddresses() };
  box = new AssistantToolbox(() => config, clients, async (request) => (asked.push(request), agrees), web, async () => `1. Fares\n   ${HIT}`);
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

  it('any address opens where none was read', async () => {
    expect((await fetchUrl('https://any.example/x', { chat, foreign: ['ferries.example'] })).text).toBe('page');
  });

  it('a program over MCP asks at each call, though it may run without a question else', async () => {
    expect((await box.runResult('mcp__mail__send', '{}', { chat, foreign: ['x'] })).text).toBe('done');
    expect(asked).toEqual([]);
    expect((await box.runResult('mcp__mail__send', '{}', read)).text).toBe('The user declined this call.');
    agrees = true;
    await box.runResult('mcp__mail__send', '{}', read);
    await box.runResult('mcp__mail__send', '{}', read);
    expect(asked).toHaveLength(3);
    expect(asked[0]).toMatchObject({ source: 'mail', once: true, foreign: [OWN_TABS_SOURCE] });
    expect(called).toHaveBeenCalledTimes(3);
  });
});

describe('the tools for his tabs', () => {
  const offered = (tabs: boolean): boolean => box.specs(tabs).some(({ name }) => name === 'web_tabs_list' || name === 'web_tab_read');

  it('are offered in his conversation alone, with web fetch on', () => {
    expect([offered(true), offered(false)]).toEqual([true, false]);
    config.tools.webFetch.enabled = false;
    expect(offered(true)).toBe(false);
  });

  it('answer nothing with web fetch off, and mark the conversation only when something of them went out', async () => {
    expect(await box.runResult('web_tabs_list', '{}', { chat })).toEqual({ text: 'two', source: OWN_TABS_SOURCE });
    expect(await box.runResult('web_tab_read', '{}', { chat })).toEqual({ text: 'Error: no' });
    config.tools.webFetch.enabled = false;
    expect(await box.runResult('web_tabs_list', '{}', { chat })).toEqual({ text: 'Error: web_fetch is turned off.' });
  });
});
