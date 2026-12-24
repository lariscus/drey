import * as http from 'node:http';
import * as net from 'node:net';
import type { AddressInfo } from 'node:net';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newAccessKey } from './access-key';
import { McpHttpTransport } from './http-transport';

const LIST = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' });

let port = 0;
let required: string | null = null;
let built = 0;
let transport: McpHttpTransport;

async function freePort(): Promise<number> {
  const probe = net.createServer();
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const { port: free } = probe.address() as AddressInfo;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return free;
}

function mcpServer(): Server {
  built++;
  const server = new Server({ name: 'test', version: '1' }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [] }));
  return server;
}

interface Asked {
  readonly key?: string;
  readonly authorization?: string;
  readonly method?: string;
  readonly path?: string;
  readonly headers?: Record<string, string>;
  readonly agent?: http.Agent;
}

function ask({ key, authorization, method = 'POST', path = '/mcp', headers = {}, agent }: Asked = {}): Promise<{ status: number; body: string }> {
  const auth = authorization ?? (key === undefined ? undefined : `Bearer ${key}`);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1', port, path, method, agent,
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(auth === undefined ? {} : { Authorization: auth }), ...headers },
      },
      (res) => {
        let body = '';
        res.on('data', (chunk: Buffer) => (body += chunk.toString('utf8')));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
      },
    );
    req.on('error', reject);
    req.end(method === 'POST' ? LIST : undefined);
  });
}

beforeEach(async () => {
  required = null;
  built = 0;
  port = await freePort();
  transport = new McpHttpTransport(mcpServer, () => required);
  await transport.start(port);
});

afterEach(() => transport.stop());

describe('the MCP endpoint without a key asked for', () => {
  it('answers with and without one, and keeps web pages, other paths and other methods out', async () => {
    expect((await ask()).status).toBe(200);
    expect((await ask({ key: 'anything' })).status).toBe(200);
    expect((await ask({ headers: { Origin: 'https://evil.example' } })).status).toBe(403);
    expect((await ask({ path: '/other' })).status).toBe(404);
    expect((await ask({ method: 'GET' })).status).toBe(405);
  });
});

describe('the MCP endpoint with a key asked for', () => {
  it('answers the right key, and gives everything else a bare 401 before a server is built', async () => {
    required = newAccessKey();
    expect((await ask({ key: required })).status).toBe(200);
    built = 0;
    const refused: Asked[] = [
      {},
      { key: newAccessKey() },
      { key: `${required}x` },
      { authorization: required },
      { authorization: `Basic ${required}` },
      { authorization: 'Bearer ' },
      { path: `/mcp?key=${required}` },
      { path: '/other' },
      { headers: { Origin: 'https://evil.example' } },
      ...['GET', 'DELETE', 'OPTIONS', 'PUT'].map((method) => ({ method })),
    ];
    for (const one of refused) {
      expect(await ask(one), JSON.stringify(Object.keys(one))).toEqual({ status: 401, body: '' });
    }
    expect(built).toBe(0);
  });

  it('lets nobody in while the key is missing', async () => {
    required = '';
    expect((await ask()).status).toBe(401);
    expect((await ask({ authorization: 'Bearer ' })).status).toBe(401);
  });

  it('refuses the old key after a new one, also on a connection that is open', async () => {
    const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
    try {
      expect((await ask({ agent })).status).toBe(200);
      const old = newAccessKey();
      required = old;
      expect((await ask({ agent })).status).toBe(401);
      expect((await ask({ agent, key: old })).status).toBe(200);
      required = newAccessKey();
      expect((await ask({ agent, key: old })).status).toBe(401);
      expect((await ask({ agent, key: required })).status).toBe(200);
    } finally {
      agent.destroy();
    }
  });

  it('ends a request let in before the change, when the settings are applied', async () => {
    const socket = net.connect(port, '127.0.0.1');
    socket.on('error', () => undefined);
    const closed = new Promise<void>((resolve) => socket.once('close', () => resolve()));
    socket.write(`POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nContent-Type: application/json\r\nAccept: application/json, text/event-stream\r\nContent-Length: ${LIST.length}\r\n\r\n`);
    await vi.waitFor(() => expect(built).toBe(1));
    required = newAccessKey();
    await transport.start(port);
    await closed;
    expect((await ask({ key: required })).status).toBe(200);
  });

  it('writes no key to the log', async () => {
    const said: string[] = [];
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(console, level).mockImplementation((...args) => void said.push(args.map(String).join(' '))));
    try {
      required = newAccessKey();
      const wrong = newAccessKey();
      await ask({ key: required });
      await ask({ key: wrong });
      await ask({ key: required, headers: { 'Content-Type': 'text/plain' } });
      expect(said.filter((line) => line.includes(required!) || line.includes(wrong))).toEqual([]);
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
  });
});
