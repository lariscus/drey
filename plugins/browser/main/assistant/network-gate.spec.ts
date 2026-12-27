import * as http from 'node:http';
import { connect, createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SiteGate } from '../../../../packages/web-tools/src/index';
import { NetworkGate, type GateLimits } from './network-gate';
import { Onward } from './onward';

/** The proxy the Assistant's tabs go through (ADR-0177), asked over real sockets; every server stands on this computer. */

const closing: (() => void)[] = [];
afterEach(() => closing.splice(0).forEach((close) => close()));

const listen = async (server: Server): Promise<number> => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  closing.push(() => server.close());
  return (server.address() as AddressInfo).port;
};

/** A site on this computer: its requests, as it got them. */
async function site(): Promise<{ port: number; got: http.IncomingMessage[]; server: http.Server }> {
  const got: http.IncomingMessage[] = [];
  const server = http.createServer((request, response) => {
    got.push(request);
    response.writeHead(200, { 'content-type': 'text/plain', 'set-cookie': ['a=1', 'b=2'] }).end(`fares ${request.url}`);
  });
  return { port: await listen(server), got, server };
}

/** `ferries.example` is the one public name; it leads to the servers above. */
const sites = new SiteGate({
  lookup: async (host) => [{ address: host === 'rebind.example' ? '10.0.0.7' : '93.184.216.34' }],
  testSite: (url) => (url.hostname === 'ferries.example' ? ['127.0.0.1'] : null),
});

async function gate(limits: Partial<GateLimits> = {}): Promise<{ gate: NetworkGate; died: ReturnType<typeof vi.fn>; key: string }> {
  const died = vi.fn();
  const made = new NetworkGate({ check: (address) => sites.check(address), onward, died, limits });
  await made.start();
  closing.push(() => made.close());
  return { gate: made, died, key: `Proxy-Authorization: Basic ${Buffer.from(`${made.username}:${made.password}`).toString('base64')}\r\n` };
}

/** A network without a proxy. */
const onward = new Onward({ way: async () => ({ proxies: [], direct: true }), door: { tunnel: async () => 'unreachable', loggedIn: async () => 'unreachable' }, stopped: () => undefined });

/** What the gate answers to these bytes, until it closes or `until` stands in the answer. */
function said(port: number, bytes: string, until = '\0'): Promise<string> {
  return new Promise((resolve) => {
    const socket: Socket = connect(port, '127.0.0.1', () => socket.write(bytes));
    let text = '';
    closing.push(() => socket.destroy());
    socket.on('data', (data) => {
      text += data.toString('latin1');
      if (text.includes(until)) {
        resolve(text);
      }
    });
    socket.on('error', () => resolve(text));
    socket.on('close', () => resolve(text));
  });
}

describe('NetworkGate: who may use it', () => {
  it('listens on this computer only, and has another password with every start', async () => {
    const [one, two] = [await gate(), await gate()];
    const server = (one.gate as unknown as { server: http.Server }).server;
    expect((server.address() as AddressInfo).address).toBe('127.0.0.1');
    expect(one.gate.password).not.toBe(two.gate.password);
    expect(one.gate.password.length).toBeGreaterThanOrEqual(43);
  });

  it('refuses whoever has no password or a wrong one, and tells nothing', async () => {
    const { port, got } = await site();
    const { gate: made } = await gate();
    const wrong = `Proxy-Authorization: Basic ${Buffer.from('drey:guess').toString('base64')}\r\n`;
    for (const head of ['', wrong]) {
      const tunnel = await said(made.port, `CONNECT ferries.example:${port} HTTP/1.1\r\nHost: ferries.example\r\n${head}\r\n`);
      const page = await said(made.port, `GET http://ferries.example:${port}/ HTTP/1.1\r\nHost: ferries.example\r\n${head}\r\n`);
      for (const answer of [tunnel, page]) {
        expect(answer).toMatch(/^HTTP\/1\.1 407 /);
        expect(answer).not.toMatch(/drey|ferries|assistant/i);
      }
    }
    expect(got).toEqual([]);
  });

  it('does not answer a request that is not one for a proxy', async () => {
    const { gate: made, key } = await gate();
    expect(await said(made.port, 'GET / HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n')).toBe('');
    expect(await said(made.port, `GET / HTTP/1.1\r\nHost: 127.0.0.1\r\n${key}\r\n`)).toBe('');
  });

  it('knows its own question for a password from every other one', async () => {
    const { gate: made } = await gate();
    const own = { isProxy: true, host: '127.0.0.1', port: made.port };
    expect(made.isAskedBy(own)).toBe(true);
    for (const other of [{ ...own, isProxy: false }, { ...own, host: 'ferries.example' }, { ...own, port: made.port + 1 }]) {
      expect(made.isAskedBy(other)).toBe(false);
    }
    made.close();
    expect(made.isAskedBy(own)).toBe(false);
  });
});

describe('NetworkGate: where it leads', () => {
  it('hands a page through, without the password and with every cookie', async () => {
    const { port, got } = await site();
    const { gate: made, key } = await gate();
    const answer = await said(made.port, `GET http://ferries.example:${port}/a?b=1 HTTP/1.1\r\nHost: evil.example\r\nCookie: c=3\r\n${key}\r\n`, 'fares');
    expect(answer).toMatch(/fares \/a\?b=1/);
    expect(answer.match(/set-cookie/gi)).toHaveLength(2);
    expect(got[0]?.headers).toMatchObject({ host: `ferries.example:${port}`, cookie: 'c=3' });
    expect(got[0]?.headers).not.toHaveProperty('proxy-authorization');
  });

  it('opens a tunnel and hands bytes through both ways', async () => {
    const port = await listen(createServer((socket) => socket.on('data', (data) => socket.write(`echo ${data}`))));
    const { gate: made, key } = await gate();
    const answer = await said(made.port, `CONNECT ferries.example:${port} HTTP/1.1\r\n${key}\r\nhello`, 'echo');
    expect(answer).toMatch(/^HTTP\/1\.1 200 [^\r]*\r\n\r\necho hello/);
  });

  it.each(['127.0.0.1', 'localhost', 'a.localhost', '[::1]', '[::ffff:127.0.0.1]', '2130706433', '0', 'nas', 'nas.local', 'rebind.example', '169.254.169.254'])(
    'reaches nothing on this computer or its network: %s',
    async (host) => {
      const { port, got } = await site();
      const { gate: made, key } = await gate();
      expect(await said(made.port, `CONNECT ${host}:${port} HTTP/1.1\r\n${key}\r\n`)).toMatch(/^HTTP\/1\.1 403 Forbidden\r\nContent-Length: 0/);
      expect(await said(made.port, `GET http://${host}:${port}/ HTTP/1.1\r\nHost: x\r\n${key}\r\n`)).toMatch(/^HTTP\/1\.1 403 /);
      expect(got).toEqual([]);
    },
  );

  it('connects to the address it checked, and asks for the name once', async () => {
    const { port } = await site();
    const answers = ['127.0.0.1', '10.0.0.7'];
    const check = vi.fn((address: string) => new SiteGate({ testSite: () => [answers.shift() ?? ''] }).check(address));
    const made = new NetworkGate({ check, onward, died: vi.fn() });
    await made.start();
    closing.push(() => made.close());
    const key = `Proxy-Authorization: Basic ${Buffer.from(`${made.username}:${made.password}`).toString('base64')}\r\n`;
    expect(await said(made.port, `GET http://moves.example:${port}/ HTTP/1.1\r\nHost: x\r\n${key}\r\n`, 'fares')).toContain('fares /');
    expect(check).toHaveBeenCalledTimes(1);
  });

  it('answers its greeting itself, and only with the password', async () => {
    const { gate: made, key } = await gate();
    expect(await said(made.port, `GET ${made.greeting} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n${key}\r\n`)).toMatch(/^HTTP\/1\.1 204 /);
    expect(await said(made.port, `GET ${made.greeting} HTTP/1.1\r\nHost: x\r\n\r\n`)).toMatch(/^HTTP\/1\.1 407 /);
  });
});

describe('NetworkGate: a page cannot use it up', () => {
  it('closes a connection whose head is too large or never ends', async () => {
    const { gate: made, key } = await gate({ headBytes: 2048, headMs: 200 });
    expect(await said(made.port, `GET http://ferries.example/ HTTP/1.1\r\n${key}X: ${'x'.repeat(4096)}\r\n\r\n`)).not.toContain('200');
    expect(await said(made.port, 'CONNECT ferries')).not.toContain('200');
  });

  it('closes a tunnel nobody uses', async () => {
    const port = await listen(createServer((socket) => socket.on('error', () => undefined)));
    const { gate: made, key } = await gate({ idleMs: 150 });
    expect(await said(made.port, `CONNECT ferries.example:${port} HTTP/1.1\r\n${key}\r\n`)).toMatch(/^HTTP\/1\.1 200 /);
  });

  it('takes no more connections than its limit', async () => {
    const { gate: made, key } = await gate({ connections: 1 });
    const port = await listen(createServer((socket) => socket.on('error', () => undefined)));
    const connected = `CONNECT ferries.example:${port} HTTP/1.1\r\n${key}\r\n`;
    expect(await said(made.port, connected, '\r\n\r\n')).toContain('200');
    expect(await said(made.port, connected, '\r\n\r\n')).toBe('');
  });
});

/** What the browser gets when a site answers with these bytes. */
async function answered(bytes: string): Promise<string> {
  const port = await listen(createServer((socket) => socket.on('error', () => undefined).once('data', () => socket.write(bytes, 'latin1'))));
  const { gate: made, key } = await gate();
  return said(made.port, `GET http://ferries.example:${port}/ HTTP/1.1\r\nHost: x\r\n${key}\r\n`, '\r\n\r\n');
}

describe('NetworkGate: what a site answers', () => {
  it.each([
    ['no status', '000 x'],
    ['a status below all', '099 x'],
    ['a status above all', '700 x'],
    ['another protocol', '101 Switching\r\nUpgrade: x\r\nConnection: Upgrade'],
    ['a question of a proxy', '407 x\r\nProxy-Authenticate: Basic realm="web"'],
    ['the head of one with a page', '200 ok\r\nProxy-Authenticate: Basic realm="web"'],
  ])('turns %s into its own refusal', async (_name, head) => {
    const answer = await answered(`HTTP/1.1 ${head}\r\nContent-Length: 0\r\n\r\n`);
    expect(answer).toMatch(/^HTTP\/1\.1 502 /);
    expect(answer).not.toMatch(/proxy-authenticate|upgrade: x/i);
  });

  it('passes on no words of the site beside the status, and survives characters that no head may have', async () => {
    const answer = await answered('HTTP/1.1 200 a\x01b\r\nContent-Length: 0\r\n\r\n');
    expect(answer).not.toContain('\x01');
    expect(await answered('HTTP/1.1 404 Look at this\r\nContent-Length: 0\r\n\r\n')).toMatch(/^HTTP\/1\.1 404 Not Found/);
  });
});

describe('NetworkGate: its end', () => {
  it('takes every open connection with it, and says that it died', async () => {
    const port = await listen(createServer((socket) => socket.on('error', () => undefined)));
    const { gate: made, key, died } = await gate();
    const standing = said(made.port, `CONNECT ferries.example:${port} HTTP/1.1\r\n${key}\r\n`);
    await vi.waitFor(() => expect((made as unknown as { open: Set<unknown> }).open.size).toBe(2));
    (made as unknown as { server: http.Server }).server.emit('error', new Error('killed'));
    expect(await standing).toContain('200');
    await vi.waitFor(() => expect(died).toHaveBeenCalledTimes(1));
  });

  it('is no death when Drey closes it', async () => {
    const { gate: made, died } = await gate();
    const server = (made as unknown as { server: http.Server }).server;
    const ended = new Promise((resolve) => server.once('close', resolve));
    made.close();
    await ended;
    expect(died).not.toHaveBeenCalled();
  });
});
