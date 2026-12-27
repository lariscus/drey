import { describe, expect, it, vi } from 'vitest';
import { siteGate } from './sites';
import { testSites } from './test-sites';
import { WebTabs } from './web-tabs';

const reader = () => ({ read: vi.fn(), answer: vi.fn(() => true), ownTabs: () => [], readOwn: async () => null, useOwn: async () => ({ kind: 'no-tab' as const }), clear: vi.fn(async () => undefined) });

describe('WebTabs', () => {
  it('takes a reader from the browser plugin and from no other, and lets go of it', async () => {
    const tabs = new WebTabs(vi.fn(), vi.fn());
    expect(() => tabs.register('stranger', () => reader())).toThrow('only the plugin "browser"');
    expect([tabs.reader, tabs.answer('n', 'continue'), await tabs.clear()]).toEqual([null, false, false]);
    const mine = reader();
    const off = tabs.register('browser', () => mine);
    expect([tabs.answer('n', 'continue'), await tabs.clear()]).toEqual([true, true]);
    off();
    expect(tabs.reader).toBeNull();
  });
});

describe('the sites of a test', () => {
  const env = { DREY_E2E_WEB_SITES: 'ferries.example:4001, router.lan:80,localhost:9,bank.com:443' };

  it('are only names nobody can own, each with its port', () => {
    const sites = testSites(env.DREY_E2E_WEB_SITES)!;
    const at = (url: string): unknown => sites(new URL(url));
    expect([at('http://ferries.example:4001/a'), at('http://ferries.example:4002/'), at('http://router.lan/'), at('http://localhost:9/'), at('https://bank.com/')]).toEqual([['127.0.0.1'], null, null, null, null]);
    expect(testSites(undefined)).toBeUndefined();
  });

  it('do not exist in a packaged Drey: it does not even load the file', async () => {
    const load = vi.fn(() => ({ testSites, TEST_SITES_VARIABLE: 'DREY_E2E_WEB_SITES' as const }));
    expect(await siteGate(false, {}, env, load).check('http://ferries.example:4001/')).toHaveProperty('pass');
    load.mockClear();
    const closed = siteGate(true, {}, env, load);
    expect(load).not.toHaveBeenCalled();
    expect(await closed.check('http://127.0.0.1:4001/')).toMatchObject({ why: 'local' });
    expect(await closed.check('http://localhost:4001/')).toMatchObject({ why: 'local' });
  });
});
