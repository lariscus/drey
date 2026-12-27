import { createServer as createHttpServer } from 'node:http';
import { createServer, type AddressInfo, type Server } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AddressLookup } from './address-guard';
import { SiteGate } from './site-gate';
import { runWebFetch } from './web-fetch';

const over = (lookup: AddressLookup): SiteGate => new SiteGate({ lookup });

/**
 * The page reader connects to the address it checked (ADR-0063). The specs put a dispatcher of their own under
 * Node's `fetch`: it notes where a request would connect to and leads it to a server on this computer.
 */

interface Sent {
  readonly origin: string;
  readonly host: string | undefined;
  readonly servername: string | undefined;
}
interface Dispatcher {
  dispatch(options: Record<string, unknown>, handler: unknown): boolean;
}

const SLOTS = ['undici.globalDispatcher.1', 'undici.globalDispatcher.2'].map((name) => Symbol.for(name));
const slots = globalThis as unknown as Record<symbol, Dispatcher | undefined>;
let before: (Dispatcher | undefined)[];
let sent: Sent[];
let server: Server | null;

const listen = async (made: Server): Promise<number> => {
  server = made;
  await new Promise<void>((resolve) => made.listen(0, '127.0.0.1', resolve));
  return (made.address() as AddressInfo).port;
};

/** Node's own dispatcher, with every connection led to `port`; one to an address in `dead` goes to a closed port. */
function leadTo(port: number, dispatcherName = 'Agent', dead: readonly string[] = []): void {
  const real = before.find((one) => one !== undefined)!;
  class Leading implements Dispatcher {
    dispatch(options: Record<string, unknown>, handler: unknown): boolean {
      const origin = String(options['origin']);
      const headers = options['headers'] as Record<string, string>;
      sent.push({ origin, host: headers['host'], servername: options['servername'] as string | undefined });
      const url = new URL(origin);
      const to = dead.includes(url.hostname) ? 1 : port;
      return real.dispatch({ ...options, origin: `${url.protocol}//127.0.0.1:${to}` }, handler);
    }
  }
  Object.defineProperty(Leading, 'name', { value: dispatcherName });
  const leading = new Leading();
  SLOTS.forEach((slot) => (slots[slot] = leading));
}

beforeEach(async () => {
  // Node sets its dispatcher with the first fetch.
  await fetch('data:,');
  before = SLOTS.map((slot) => slots[slot]);
  sent = [];
  server = null;
});
afterEach(async () => {
  SLOTS.forEach((slot, i) => (slots[slot] = before[i]));
  await new Promise<void>((resolve) => (server === null ? resolve() : server.close(() => resolve())));
});

describe('runWebFetch connects to the checked address', () => {
  it('asks for the name once per hop and connects to that answer, after a redirect too', async () => {
    const port = await listen(
      createHttpServer((req, res) => {
        if (req.headers.host === 'first.example') {
          res.writeHead(302, { location: 'http://second.example:8080/b', connection: 'close' }).end();
        } else {
          res.writeHead(200, { 'content-type': 'text/plain', connection: 'close' }).end(`${req.headers.host} ${req.url}`);
        }
      }),
    );
    leadTo(port);
    const asked: string[] = [];
    const lookup: AddressLookup = async (host) => {
      asked.push(host);
      return [{ address: host === 'first.example' ? '93.184.216.34' : '2606:2800:220:1::1' }];
    };

    expect(await runWebFetch({ url: 'http://first.example/a' }, undefined, fetch, over(lookup))).toBe('second.example:8080 /b');
    expect(asked).toEqual(['first.example', 'second.example']);
    expect(sent.map((one) => [one.origin, one.host])).toEqual([
      ['http://93.184.216.34', 'first.example'],
      ['http://[2606:2800:220:1::1]:8080', 'second.example:8080'],
    ]);
  });

  it('keeps the name in the TLS greeting', async () => {
    let greeting = '';
    const port = await listen(
      createServer((socket) => {
        socket.on('error', () => undefined);
        socket.once('data', (data) => {
          greeting = data.toString('latin1');
          socket.destroy();
        });
      }),
    );
    leadTo(port);
    await runWebFetch({ url: 'https://public.example/' }, undefined, fetch, over(async () => [{ address: '93.184.216.34' }]));
    expect(sent[0]).toEqual({ origin: 'https://93.184.216.34', host: 'public.example', servername: 'public.example' });
    expect(greeting).toContain('public.example');
  });

  it('tries the next checked address when one does not answer, IPv4 first', async () => {
    const port = await listen(createHttpServer((_req, res) => res.writeHead(200, { 'content-type': 'text/plain', connection: 'close' }).end('there')));
    leadTo(port, 'Agent', ['93.184.216.34']);
    const lookup: AddressLookup = async () => [{ address: '2606:2800:220:1::1' }, { address: '93.184.216.34' }];
    expect(await runWebFetch({ url: 'http://public.example/' }, undefined, fetch, over(lookup))).toBe('there');
    expect(sent.map((one) => one.origin)).toEqual(['http://93.184.216.34', 'http://[2606:2800:220:1::1]']);
  });

  it('leaves the name to a proxy from the environment, after the same check', async () => {
    const port = await listen(createHttpServer((_req, res) => res.writeHead(200, { 'content-type': 'text/plain', connection: 'close' }).end('there')));
    leadTo(port, 'EnvHttpProxyAgent');
    expect(await runWebFetch({ url: 'http://public.example/' }, undefined, fetch, over(async () => [{ address: '93.184.216.34' }]))).toBe('there');
    expect(sent.map((one) => one.origin)).toEqual(['http://public.example']);
    expect(await runWebFetch({ url: 'http://public.example/' }, undefined, fetch, over(async () => [{ address: '10.0.0.1' }]))).toMatch(/local network/);
  });

  it('reaches a name only the proxy of the network knows over that proxy alone', async () => {
    leadTo(1);
    const sites = new SiteGate({ lookup: async () => [], proxied: async () => true });
    expect(await runWebFetch({ url: 'http://public.example/' }, undefined, fetch, sites)).toMatch(/^Error: could not fetch/);
    expect(sent).toEqual([]);
    const throughProxy = async (): Promise<Response> => new Response('there', { headers: { 'content-type': 'text/plain' } });
    expect(await runWebFetch({ url: 'http://public.example/' }, undefined, throughProxy, sites)).toBe('there');
  });

  it('fetches nothing for a name without an address', async () => {
    leadTo(1);
    expect(await runWebFetch({ url: 'http://public.example/' }, undefined, fetch, over(async () => []))).toMatch(/^Error: .*no address/);
    expect(sent).toEqual([]);
  });
});
