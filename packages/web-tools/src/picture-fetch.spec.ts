import { describe, expect, it } from 'vitest';
import { parseBlockedSites } from './index';
import { fetchPicture } from './picture-fetch';
import { SiteGate } from './site-gate';

const gate = (ip = '93.184.216.34', blocked = ''): SiteGate => new SiteGate({ lookup: async () => [{ address: ip }], blocked: async () => parseBlockedSites(blocked) });
const answering = (answer: (url: string) => Response) => {
  const reached: string[] = [];
  return { reached, fetchFn: (async (url: string | URL) => (reached.push(String(url)), answer(String(url)))) as typeof fetch };
};

describe('the picture of a page', () => {
  it('comes as its bytes', async () => {
    const { fetchFn } = answering(() => new Response(new Uint8Array([1, 2])));
    expect([...((await fetchPicture('https://a.example/p.png', gate(), undefined, fetchFn)) as Uint8Array)]).toEqual([1, 2]);
  });

  it('is not asked for at a site of his list or in the private network, also where a redirect leads there', async () => {
    const moved = answering(() => new Response(null, { status: 302, headers: { location: 'https://bank.example/p.png' } }));
    expect(await fetchPicture('https://a.example/p.png', gate(undefined, 'bank.example'), undefined, moved.fetchFn)).toMatchObject({ error: expect.stringMatching(/^Error: /) });
    expect(moved.reached).toEqual(['https://a.example/p.png']);
    const none = answering(() => new Response('x'));
    expect(await fetchPicture('https://a.example/p.png', gate('192.168.0.4'), undefined, none.fetchFn)).toHaveProperty('error');
    expect(none.reached).toEqual([]);
  });

  it('is left where it is too large, by its word or by its bytes, and where the site has none', async () => {
    const said = answering(() => new Response('x', { headers: { 'content-length': String(26 * 1024 * 1024) } }));
    const grown = answering(() => new Response(new Uint8Array(26 * 1024 * 1024)));
    const gone = answering(() => new Response('', { status: 404, statusText: 'Not Found' }));
    const text = async ({ fetchFn }: { fetchFn: typeof fetch }) => ((await fetchPicture('https://a.example/p.png', gate(), undefined, fetchFn)) as { error: string }).error;
    expect([await text(said), await text(grown), await text(gone)]).toEqual([expect.stringContaining('larger than 25 MB'), expect.stringContaining('larger than 25 MB'), expect.stringContaining('404 Not Found')]);
  });

  it('ends with the turn', async () => {
    const stop = new AbortController();
    stop.abort();
    const { fetchFn } = answering(() => { throw new DOMException('stopped', 'AbortError'); });
    await expect(fetchPicture('https://a.example/p.png', gate(), stop.signal, fetchFn)).rejects.toThrow();
  });
});
