import * as http from 'node:http';
import { connect, createServer, type AddressInfo, type Server } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SiteGate } from '../../../../packages/web-tools/src/index';
import { readWay } from '../../../../shared/node/system-way';
import type { SitePass } from '../../../../shared/plugin-api/web-tabs.js';
import { companyProxy, type CompanyProxy } from '../../../../test-support/company-proxy';
import { NetworkGate } from './network-gate';
import { Onward } from './onward';
import { ProxyDoor, type Caller } from './proxy-door';

/** The gate behind the proxy of a company (ADR-0199), over real sockets on this computer; Chromium is played by a few lines. */

const closing: (() => void)[] = [];
afterEach(() => closing.splice(0).forEach((close) => close()));

const listen = async (server: Server): Promise<number> => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  closing.push(() => server.close());
  return (server.address() as AddressInfo).port;
};

/** Asks as Chromium does: answers the question for the Windows login on the same connection, and no other question. */
function caller(): Caller {
  let door = 0;
  return {
    ready: (port) => ((door = port), Promise.resolve()),
    ask: (method, url, gaveUp) => {
      const words = url.startsWith('https:') ? `CONNECT ${new URL(url).hostname}:${new URL(url).port || 443}` : `${method} ${url}`;
      const send = (login: string): unknown => socket.write(`${words} HTTP/1.1\r\n${login}\r\n`);
      const socket = connect(door, '127.0.0.1', () => send(''));
      socket.on('data', (data) => (/NTLM/.test(data.toString()) ? send('Proxy-Authorization: NTLM bGVn\r\n') : gaveUp()));
      socket.on('error', () => undefined).on('close', gaveUp);
      return { abort: () => socket.destroy() };
    },
  };
}

let proxy: CompanyProxy;
let stopped: (string | null)[];
let got: string[];
let way: string;

/** `ferries.example` is known here and to the proxy, `fares.example` to the proxy alone, `rebind.example` leads into the network. */
async function gate(): Promise<{ ask: (bytes: string, until?: string) => Promise<string> }> {
  const sites = new SiteGate({
    lookup: (host) => (host === 'fares.example' ? Promise.reject(new Error('ENOTFOUND')) : Promise.resolve([{ address: host === 'rebind.example' ? '10.0.0.7' : '93.184.216.34' }])),
    proxied: () => Promise.resolve(readWay(way).proxies.length > 0),
  });
  const door = new ProxyDoor(caller(), 2000);
  const onward = new Onward({ way: () => Promise.resolve(readWay(way)), door, stopped: (_address, why) => stopped.push(why) });
  const made = new NetworkGate({ check: (address) => sites.check(address), onward, died: () => undefined, limits: { connectMs: 1000 } });
  await made.start();
  closing.push(() => made.close(), () => door.close());
  const key = `Proxy-Authorization: Basic ${Buffer.from(`${made.username}:${made.password}`).toString('base64')}\r\n`;
  return {
    ask: (bytes, until = '\0') =>
      new Promise((resolve) => {
        const [head = '', ...rest] = bytes.split('\r\n\r\n');
        const socket = connect(made.port, '127.0.0.1', () => socket.write([`${head}\r\n${key}`, ...rest].join('\r\n')));
        let text = '';
        closing.push(() => socket.destroy());
        socket.on('data', (data) => ((text += data.toString('latin1')), text.includes(until) && resolve(text)));
        socket.on('error', () => resolve(text)).on('close', () => resolve(text));
      }),
  };
}

beforeEach(async () => {
  got = [];
  stopped = [];
  const page = await listen(
    http.createServer((request, response) => {
      got.push(`${request.method} ${request.url} ${request.headers.host} ${'proxy-authorization' in request.headers}`);
      let body = '';
      request.on('data', (data) => (body += String(data))).on('end', () => response.end(`fares ${body}`));
    }),
  );
  const echo = await listen(createServer((socket) => socket.on('error', () => undefined).on('data', (data) => socket.write(`echo ${data}`))));
  proxy = await companyProxy({ 'ferries.example': page, 'fares.example': page, 'secure.example': echo, 'rebind.example': page }, 'open', 2);
  closing.push(() => proxy.close());
  way = `PROXY 127.0.0.1:${proxy.port}`;
});

const page = (address: string, more = ''): string => `GET ${address} HTTP/1.1\r\nHost: x\r\n${more}\r\n`;
const tunnel = (site: string): string => `CONNECT ${site} HTTP/1.1\r\nHost: ${site}\r\n\r\nhello`;

describe('the gate behind the proxy of a network', () => {
  it('hands a tunnel and a page on to the proxy, by name', async () => {
    const { ask } = await gate();
    expect(await ask(tunnel('secure.example:443'), 'echo')).toMatch(/^HTTP\/1\.1 200 .*\r\n\r\necho hello/);
    expect(await ask(page('http://ferries.example/a?b=1'), 'fares')).toContain('fares');
    expect(proxy.asked).toEqual(['CONNECT secure.example:443', 'GET http://ferries.example/a?b=1']);
    expect(got).toEqual(['GET /a?b=1 ferries.example false']);
  });

  it('logs in to a proxy that asks for the Windows login, on the connection it then uses', async () => {
    proxy.rule = 'windows';
    const { ask } = await gate();
    expect(await ask(tunnel('secure.example:443'), 'echo')).toMatch(/^HTTP\/1\.1 200 .*\r\n\r\necho hello/);
    expect(proxy.asked).toEqual(['CONNECT secure.example:443', 'CONNECT secure.example:443 (NTLM)', 'CONNECT secure.example:443 (NTLM)']);
    expect(await ask(page('http://ferries.example/a'), 'fares')).toContain('fares');
    expect(await ask('POST http://ferries.example/b HTTP/1.1\r\nHost: x\r\nContent-Length: 4\r\n\r\nbody', 'fares body')).toContain('fares body');
    expect(got).toEqual(['GET /a ferries.example false', 'POST /b ferries.example false']);
    expect(stopped.at(-1)).toBeNull();
  });

  it('gives each of many connections to one site its own', async () => {
    proxy.rule = 'windows';
    const { ask } = await gate();
    const all = [1, 2, 3, 4, 5, 6];
    expect(await Promise.all(all.map((one) => ask(`${tunnel('secure.example:443')} ${one}.`, `hello ${one}.`)))).toEqual(all.map((one) => expect.stringContaining(`echo hello ${one}.`)));
    await ask(page('http://ferries.example/first'), 'fares');
    await Promise.all(all.map((one) => ask(page(`http://ferries.example/${one}`), 'fares')));
    expect(got).toHaveLength(7);
  });

  it.each([
    ['password', 'login'],
    ['refuses', 'refused'],
  ] as const)('stays closed at a proxy that wants what Drey does not give or says no: %s', async (rule, why) => {
    proxy.rule = rule;
    const { ask } = await gate();
    expect(await ask(tunnel('secure.example:443'))).toMatch(/^HTTP\/1\.1 403 /);
    expect(stopped).toEqual([why]);
    expect(got).toEqual([]);
  });

  it('never tells the browser of the question for a password', async () => {
    proxy.rule = 'password';
    const { ask } = await gate();
    expect(await ask(page('http://ferries.example/a'))).toBe('');
    expect(stopped.at(-1)).toBe('login');
  });

  it('opens a name only the proxy knows, and goes nowhere with it without the proxy', async () => {
    const { ask } = await gate();
    expect(await ask(page('http://fares.example/a'), 'fares')).toContain('fares');
    proxy.close();
    way += ';DIRECT';
    expect(await ask(page('http://fares.example/a'))).toBe('');
    expect(stopped.at(-1)).toBe('unreachable');
  });

  it('asks the next proxy only where nobody answers', async () => {
    way = `PROXY 127.0.0.1:1;SOCKS5 127.0.0.1:${proxy.port};${way}`;
    const { ask } = await gate();
    expect(await ask(tunnel('secure.example:443'), 'echo')).toContain('echo hello');
    proxy.rule = 'refuses';
    way = `PROXY 127.0.0.1:${proxy.port};PROXY 127.0.0.1:${proxy.port}`;
    proxy.asked.length = 0;
    await ask(tunnel('secure.example:443'));
    expect(proxy.asked).toHaveLength(1);
  });

  it('goes past a proxy that is not there only where the system says so', async () => {
    const page = await listen(createServer());
    const pass = { url: `http://ferries.example:${page}/`, addresses: ['127.0.0.1'] } as unknown as SitePass;
    const door = { tunnel: async () => 'unreachable' as const, loggedIn: async () => 'unreachable' as const };
    const reach = (answer: string): ReturnType<Onward['reach']> => new Onward({ way: async () => readWay(answer), door, stopped: () => undefined }).reach(pass, true, 1000);
    expect(await reach('PROXY 127.0.0.1:1')).toBeNull();
    const direct = await reach('PROXY 127.0.0.1:1;DIRECT');
    expect(direct?.proxy).toBeNull();
    direct?.socket.destroy();
  });

  it('goes past no proxy of a kind it cannot use, and none that keeps silent', async () => {
    const silent = await listen(createServer());
    const page = await listen(createServer());
    const pass = { url: `http://ferries.example:${page}/`, addresses: ['127.0.0.1'] } as unknown as SitePass;
    const door = new ProxyDoor(caller(), 300);
    closing.push(() => door.close());
    const why: (string | null)[] = [];
    const reach = (answer: string, tunnel: boolean): ReturnType<Onward['reach']> => new Onward({ way: async () => readWay(answer), door, stopped: (_address, one) => why.push(one) }).reach(pass, tunnel, 300);
    for (const tunnel of [true, false]) {
      expect(await reach('HTTPS proxy.corp:443;DIRECT', tunnel)).toBeNull();
      expect(await reach('SOCKS5 proxy.corp:1080;DIRECT', tunnel)).toBeNull();
    }
    expect(await reach(`PROXY 127.0.0.1:${silent};DIRECT`, true)).toBeNull();
    expect(why).toEqual(['refused', 'refused', 'refused', 'refused', 'refused']);
    const gone = await reach('PROXY 127.0.0.1:1;DIRECT', true);
    expect(gone?.proxy).toBeNull();
    gone?.socket.destroy();
  });

  it.each(['127.0.0.1', '10.0.0.7', '[::1]', 'nas', 'nas.local', 'rebind.example'])('asks the proxy for nothing in this network: %s', async (host) => {
    const { ask } = await gate();
    expect(await ask(tunnel(`${host}:443`))).toMatch(/^HTTP\/1\.1 403 /);
    expect(await ask(page(`http://${host}/`))).toMatch(/^HTTP\/1\.1 403 /);
    expect(proxy.asked).toEqual([]);
  });
});

describe('the door to the proxy', () => {
  it('serves nobody who asks for what it does not wait for', async () => {
    let port = 0;
    const door = new ProxyDoor({ ready: (at) => ((port = at), Promise.resolve()), ask: () => ({ abort: () => undefined }) }, 300);
    closing.push(() => door.close());
    const waits = door.tunnel(`http://127.0.0.1:${proxy.port}`, new URL('https://secure.example/'));
    await expect.poll(() => port).not.toBe(0);
    const answer = await new Promise<string>((resolve) => {
      let text = '';
      const socket = connect(port, '127.0.0.1', () => socket.write('CONNECT other.example:443 HTTP/1.1\r\n\r\n'));
      socket.on('data', (data) => (text += String(data))).on('error', () => undefined).on('close', () => resolve(text));
    });
    expect(answer).toBe('');
    expect(proxy.asked).toEqual([]);
    expect(await waits).toBe('refused');
  });
});
