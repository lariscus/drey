import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AddressLookup } from '../../packages/web-tools/src/index';
import { readWay, type AskWay } from '../../shared/node/system-way';
import { NoProxyThere, systemFetch, type SendThrough } from './system-fetch';

const node = vi.fn(async () => new Response('by Node')) as unknown as typeof fetch;

const PUBLIC: AddressLookup = async () => [{ address: '93.184.216.34' }];

function over(answer: string, send: SendThrough = async () => new Response('by the proxy'), lookup = PUBLIC, asked: AskWay = async () => readWay(answer)): { fetch: typeof fetch; sent: { proxies: readonly string[]; url: string; method: string; headers: Record<string, string>; body: string }[] } {
  const sent: ReturnType<typeof over>['sent'] = [];
  return {
    sent,
    fetch: systemFetch(node, asked, (proxies, request, body) => {
      sent.push({ proxies, url: request.url, method: request.method, headers: Object.fromEntries(request.headers), body: Buffer.from(body ?? []).toString() });
      return send(proxies, request, body);
    }, lookup),
  };
}

describe('systemFetch', () => {
  beforeEach(() => void vi.mocked(node).mockImplementation(async () => new Response('by Node')));

  it('leaves an address without a proxy to Node as it was asked', async () => {
    const init = { method: 'POST', body: 'x' };
    expect(await (await over('DIRECT').fetch('https://model.example/v1', init)).text()).toBe('by Node');
    expect(node).toHaveBeenLastCalledWith('https://model.example/v1', { ...init, redirect: 'manual' });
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

  describe('a redirect to another address', () => {
    const KEYS = ['authorization', 'x-api-key', 'X-Subscription-Token', 'api-key', 'x-goog-api-key', 'cookie'];
    const leads = (status: number, to: string) => async (address: unknown): Promise<Response> => (String(address).endsWith('/a') ? new Response(null, { status, headers: { location: to } }) : new Response('there'));

    it.each(KEYS)('gets no %s, by either way', async (key) => {
      const { fetch, sent } = over('PROXY a.corp:1', (_proxies, { url }) => leads(302, 'https://other.example/b')(url));
      expect(await (await fetch('https://search.example/a', { headers: { [key]: 'k', accept: 'text/plain' } })).text()).toBe('there');
      expect(sent[1]?.headers).toEqual({ accept: 'text/plain' });

      vi.mocked(node).mockImplementation(leads(302, 'https://other.example/b') as typeof fetch);
      expect(await (await over('DIRECT').fetch('https://search.example/a', { headers: { [key]: 'k', accept: 'text/plain' } })).text()).toBe('there');
      expect(Object.fromEntries(new Headers(vi.mocked(node).mock.lastCall?.[1]?.headers))).toEqual({ accept: 'text/plain' });
    });

    it.each(['PROXY a.corp:1', 'DIRECT'])('gets no body that was sent with a key: %s', async (answer) => {
      vi.mocked(node).mockClear();
      vi.mocked(node).mockImplementation(leads(307, 'https://other.example/b') as typeof fetch);
      const { fetch, sent } = over(answer, (_proxies, { url }) => leads(307, 'https://other.example/b')(url));
      await expect(fetch('https://search.example/a', { method: 'POST', body: 'words', headers: { 'x-api-key': 'k' } })).rejects.toThrow('fetch failed');
      expect(sent.length + vi.mocked(node).mock.calls.length).toBe(1);
    });

    it.each(['PROXY a.corp:1', 'DIRECT'])('at the same site keeps key and body with 307: %s', async (answer) => {
      vi.mocked(node).mockImplementation(leads(307, '/b') as typeof fetch);
      const { fetch, sent } = over(answer, (_proxies, { url }) => leads(307, '/b')(url));
      expect(await (await fetch('https://search.example/a', { method: 'POST', body: 'words', headers: { 'x-api-key': 'k' } })).text()).toBe('there');
      if (answer === 'DIRECT') {
        const [address, init] = vi.mocked(node).mock.lastCall!;
        expect([address, init?.method, Buffer.from(init?.body as Uint8Array).toString(), new Headers(init?.headers).get('x-api-key')]).toEqual(['https://search.example/b', 'POST', 'words', 'k']);
      } else {
        expect(sent[1]).toMatchObject({ url: 'https://search.example/b', method: 'POST', body: 'words', headers: { 'x-api-key': 'k' } });
      }
    });
  });

  it('asks for the way at every address a redirect leads to, without a key too', async () => {
    vi.mocked(node).mockImplementation(async () => new Response(null, { status: 302, headers: { location: 'https://outside.example/f\u00c3\u00a4hre' } }));
    const { fetch, sent } = over('', undefined, PUBLIC, async (address) => readWay(address.includes('outside') ? 'PROXY a.corp:1' : 'DIRECT'));
    const answer = await fetch('https://inside.example/a');
    expect(await answer.text()).toBe('by the proxy');
    expect(answer.redirected).toBe(true);
    expect(sent.map(({ url }) => url)).toEqual(['https://outside.example/f%C3%A4hre']);
  });

  it('is Node’s own fetch in all else where no proxy is named', async () => {
    const got: string[] = [];
    const server = createServer((request, response) => {
      let body = '';
      request.on('data', (data) => (body += String(data))).on('end', () => {
        got.push(`${request.method} ${request.url} ${body}`.trim());
        if (request.url === '/slow') {
          response.write('one');
        } else if (request.url === '/there') {
          response.end('there');
        } else {
          response.writeHead(Number(request.url?.slice(1, 4)), { location: request.url === '/302slow' ? '/slow' : '/there' }).end('moved');
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const site = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const seen = async (one: typeof fetch): Promise<unknown[]> => {
      got.length = 0;
      const said: unknown[] = [];
      const ask = async (path: string, init?: RequestInit): Promise<void> => {
        said.push(await one(site + path, init).then(async (answer) => [answer.status, answer.url, answer.redirected, await answer.text()], (error: Error) => error.message));
      };
      const parts = (): RequestInit => ({ method: 'POST', body: new Blob(['parts']).stream(), duplex: 'half' }) as RequestInit;
      await ask('/there');
      for (const status of [301, 302, 303, 307, 308]) {
        await ask(`/${status}`);
        await ask(`/${status}`, { method: 'POST', body: 'words' });
        await ask(`/${status}`, parts());
        said.push(await (await one(new Request(`${site}/${status}`, { method: 'POST', body: 'words' }))).text().catch(() => 'failed'));
      }
      await ask('/302', { redirect: 'error' });
      const stop = new AbortController();
      const reader = (await one(`${site}/302slow`, { signal: stop.signal })).body!.getReader();
      said.push(Buffer.from((await reader.read()).value!).toString());
      stop.abort();
      said.push(await reader.read().then(() => 'read', (error: Error) => error.name), ...got);
      return said;
    };
    const real = globalThis.fetch;
    const expected = await seen(real);
    expect(await seen(systemFetch(real, async () => readWay('DIRECT'), () => Promise.reject(new Error('no proxy is named'))))).toEqual(expected);
    server.closeAllConnections();
    server.close();
  });

  it('goes directly to a name that leads into the network at hand', async () => {
    const { fetch, sent } = over('PROXY a.corp:1', undefined, async () => [{ address: '10.0.0.8' }]);
    expect(await (await fetch('https://models.corp.example/v1')).text()).toBe('by Node');
    expect(sent).toEqual([]);
    expect(await (await over('PROXY a.corp:1', undefined, () => Promise.reject(new Error('ENOTFOUND'))).fetch('https://model.example/v1')).text()).toBe('by the proxy');
  });

  it('is stopped while the way is still asked for, and while a name is looked up', async () => {
    const never = (): Promise<never> => new Promise(() => undefined);
    for (const { fetch } of [over('', undefined, PUBLIC, never), over('PROXY a.corp:1', undefined, never)]) {
      await expect(fetch('https://model.example/', { signal: AbortSignal.timeout(20) })).rejects.toMatchObject({ name: 'TimeoutError' });
    }
  });

  it('leaves the body of a request without a proxy alone', async () => {
    const body = new ReadableStream({ start: (to) => (to.enqueue(Buffer.from('parts')), to.close()) });
    const init = { method: 'POST', body, duplex: 'half' } as RequestInit;
    expect(await (await over('DIRECT').fetch('https://model.example/', init)).text()).toBe('by Node');
    expect(await new Response(vi.mocked(node).mock.lastCall?.[1]?.body).text()).toBe('parts');
    const again = new ReadableStream({ start: (to) => (to.enqueue(Buffer.from('parts')), to.close()) });
    const { fetch, sent } = over('PROXY a.corp:1');
    await fetch('https://model.example/', { method: 'POST', body: again, duplex: 'half' } as RequestInit);
    expect(sent[0]?.body).toBe('parts');
  });

  it('ends with the reason of the one who stopped it', async () => {
    const stop = new AbortController();
    const { fetch } = over('PROXY a.corp:1', () => (stop.abort(), Promise.reject(new Error('aborted'))));
    await expect(fetch('https://model.example/', { signal: stop.signal })).rejects.toMatchObject({ name: 'AbortError' });
  });
});
