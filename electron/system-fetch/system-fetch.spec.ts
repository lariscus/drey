import { describe, expect, it, vi } from 'vitest';
import { readWay } from '../../shared/node/system-way';
import { NoProxyThere, systemFetch, type SendThrough } from './system-fetch';

const node = vi.fn(async () => new Response('by Node')) as unknown as typeof fetch;

function over(answer: string, send: SendThrough = async () => new Response('by the proxy')): { fetch: typeof fetch; sent: { proxies: readonly string[]; url: string; method: string; headers: Record<string, string>; body: string }[] } {
  const sent: ReturnType<typeof over>['sent'] = [];
  const way = vi.fn(async () => readWay(answer));
  return {
    sent,
    fetch: systemFetch(node, way, (proxies, request, body) => {
      sent.push({ proxies, url: request.url, method: request.method, headers: Object.fromEntries(request.headers), body: Buffer.from(body ?? []).toString() });
      return send(proxies, request, body);
    }),
  };
}

describe('systemFetch', () => {
  it('leaves an address without a proxy to Node as it was asked', async () => {
    const init = { method: 'POST', body: 'x' };
    expect(await (await over('DIRECT').fetch('https://model.example/v1', init)).text()).toBe('by Node');
    expect(node).toHaveBeenLastCalledWith('https://model.example/v1', init);
  });

  it('sends the whole request through the proxies the system names', async () => {
    const { fetch, sent } = over('PROXY a.corp:1;PROXY b.corp:2');
    expect(await (await fetch('https://model.example/v1', { method: 'POST', body: '{}', headers: { 'x-api-key': 'k' } })).text()).toBe('by the proxy');
    expect(sent).toEqual([{ proxies: ['http://a.corp:1', 'http://b.corp:2'], url: 'https://model.example/v1', method: 'POST', body: '{}', headers: expect.objectContaining({ 'x-api-key': 'k' }) }]);
  });

  it.each(['http://localhost:11434/api', 'http://127.0.0.1:1234/', 'http://192.168.1.5/v1', 'http://nas/v1', 'http://[::1]:80/'])('never hands a proxy what goes to this computer or its network: %s', async (address) => {
    const { fetch, sent } = over('PROXY a.corp:1');
    expect(await (await fetch(address)).text()).toBe('by Node');
    expect(sent).toEqual([]);
  });

  it('goes on without a proxy only where none answers and the system allows it', async () => {
    const gone: SendThrough = () => Promise.reject(new NoProxyThere('gone'));
    expect(await (await over('PROXY a.corp:1;DIRECT', gone).fetch('https://model.example/')).text()).toBe('by Node');
    await expect(over('PROXY a.corp:1', gone).fetch('https://model.example/')).rejects.toThrow('fetch failed');
    await expect(over('PROXY a.corp:1;DIRECT', () => Promise.reject(new Error('refused'))).fetch('https://model.example/')).rejects.toThrow('fetch failed');
  });

  it('follows a redirect as Node does, and takes the key to no other address', async () => {
    const send: SendThrough = async (_proxies, request) => (request.url.endsWith('/a') ? new Response(null, { status: 302, headers: { location: 'https://other.example/b' } }) : new Response('there'));
    const { fetch, sent } = over('PROXY a.corp:1', send);
    expect(await (await fetch('https://model.example/a', { method: 'POST', body: 'x', headers: { authorization: 'k' } })).text()).toBe('there');
    expect(sent[1]).toMatchObject({ url: 'https://other.example/b', method: 'GET', body: '' });
    expect(sent[1]?.headers).not.toHaveProperty('authorization');
    expect((await fetch('https://model.example/a', { redirect: 'manual' })).status).toBe(302);
    await expect(fetch('https://model.example/a', { redirect: 'error' })).rejects.toThrow('fetch failed');
  });

  it('ends with the reason of the one who stopped it', async () => {
    const stop = new AbortController();
    const { fetch } = over('PROXY a.corp:1', () => (stop.abort(), Promise.reject(new Error('aborted'))));
    await expect(fetch('https://model.example/', { signal: stop.signal })).rejects.toMatchObject({ name: 'AbortError' });
  });
});
