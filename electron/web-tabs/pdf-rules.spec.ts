import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SiteGate, parseBlockedSites } from '../../packages/web-tools/src/index';
import { DEFAULT_APP_CONFIG } from '../../shared/app-config';
import type { PdfReader } from '../../shared/pdf-text';
import type { WebTabChat } from '../../shared/plugin-api/web-tabs';
import { OWN_TABS_SOURCE } from '../../shared/vault-tools';
import { AssistantToolbox, type McpClientManager } from '../mcp-client';
import { KnownAddresses } from './known-addresses';
import { OpenedPages } from './opened-pages';
import { PageReading, plainReading } from './page-reading';

/** A PDF of the web is read under the rules of the page it stands for: the list, the mark, and what opens after one of his tabs was read (ADR-0183). */
const PLAN = 'https://ferries.example/plan.pdf';
const NAMED = 'https://weather.example/norderwiek';
const config = structuredClone(DEFAULT_APP_CONFIG);
const read = vi.fn<PdfReader['read']>(async () => ({ kind: 'pages', count: 1, read: [{ page: 1, lines: [`Weather: ${NAMED}.`] }] }));
const reached: string[] = [];
const asked: unknown[] = [];
const chat: WebTabChat = { chat: 'chats/a.md', page: () => undefined, typed: () => [] };
const afterHisTab = { chat, foreign: [OWN_TABS_SOURCE] };
let box: AssistantToolbox;
const open = (url: string, call: object = { chat }) => box.runResult('web_fetch', JSON.stringify({ url }), call);

beforeEach(() => {
  Object.assign(config.tools.webFetch, { enabled: true, approval: 'allow' });
  [reached.length, asked.length] = [0, 0];
  read.mockClear();
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const url = String(input);
    reached.push(url);
    return url.includes('/moved') ? new Response(null, { status: 302, headers: { location: 'https://bank.example/statement.pdf' } }) : new Response('%PDF', { headers: { 'content-type': 'application/pdf' } });
  });
  const list = parseBlockedSites('bank.example');
  const sites = new SiteGate({ lookup: async () => [{ address: '93.184.216.34' }], blocked: async () => list });
  const known = new KnownAddresses();
  const pages = new PageReading({ check: (address) => sites.check(address), tabs: { reader: null }, plain: plainReading(sites, { read }), known, opened: new OpenedPages() });
  const own = { list: async () => ({ text: '', sent: false }), read: async () => ({ text: '', sent: false }) };
  box = new AssistantToolbox(() => config, { toolSpecs: () => [] } as unknown as McpClientManager, async (request) => (asked.push(request), false), { pages, own, use: { use: async () => ({ text: '', sent: false }) }, reads: { begin: () => undefined, answered: () => undefined, bring: () => undefined }, known, pictures: { find: () => 'Error: none', show: async () => '', fetched: () => null } });
});
afterEach(() => vi.unstubAllGlobals());

describe('a PDF behind an address', () => {
  it('is text from others, and says so by its site', async () => {
    expect(await open(PLAN)).toEqual({ text: expect.stringContaining('[page 1]\nWeather:'), source: 'ferries.example' });
  });

  it('of a site on his list is not loaded, also not where another site leads to it', async () => {
    expect((await open('https://bank.example/statement.pdf')).text).toMatch(/^Error: /);
    expect((await open('https://ferries.example/moved')).text).toMatch(/^Error: /);
    expect(reached).toEqual(['https://ferries.example/moved']);
    expect(read).not.toHaveBeenCalled();
  });

  it('opens after one of his tabs was read only when he agrees, and so does an address it names', async () => {
    expect((await open(PLAN, afterHisTab)).text).toMatch(/^Error: this conversation read/);
    await open(PLAN);
    for (const url of [PLAN, NAMED]) {
      expect((await open(url, afterHisTab)).text).toBe('Error: the user declined this call.');
    }
    expect((await open(`${NAMED}?d=4812`, afterHisTab)).text).toMatch(/^Error: this conversation read/);
    expect(asked).toMatchObject([PLAN, NAMED].map((opens) => ({ once: true, opens })));
    expect(reached).toEqual([PLAN]);
  });
});
