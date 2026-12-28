import * as http from 'node:http';
import * as net from 'node:net';
import type { AddressInfo } from 'node:net';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { McpKey } from '../../shared/app-config';
import { newAccessKey } from './access-key';
import { askForCaller, toolCaller } from './caller';
import { McpHttpTransport } from './http-transport';

const LIST = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' });

let port = 0;
let askKey = false;
let keys: McpKey[] = [];
let used: string[] = [];
let built = 0;
/** What a tool does while its call runs; the tool list stands for any call. */
let duringCall: () => Promise<unknown> = async () => undefined;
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
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    await duringCall();
    return { tools: [] };
  });
  return server;
}

const keyOf = (name: string): McpKey => ({ name, key: newAccessKey(), lastUsed: null });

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

/** An open request that was let in: its body is still to come. */
async function openRequest(key?: string): Promise<{ socket: net.Socket; closed: Promise<void> }> {
  const before = built;
  const socket = net.connect(port, '127.0.0.1');
  socket.on('error', () => undefined);
  const closed = new Promise<void>((resolve) => socket.once('close', () => resolve()));
  const auth = key === undefined ? '' : `Authorization: Bearer ${key}\r\n`;
  socket.write(`POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n${auth}Content-Type: application/json\r\nAccept: application/json, text/event-stream\r\nContent-Length: ${LIST.length}\r\n\r\n`);
  await vi.waitFor(() => expect(built).toBe(before + 1));
  return { socket, closed };
}

beforeEach(async () => {
  askKey = false;
  keys = [];
  used = [];
  built = 0;
  duringCall = async () => undefined;
  port = await freePort();
  transport = new McpHttpTransport(mcpServer, () => ({ askKey, keys }), (name) => used.push(name));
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
  let claude: McpKey;
  let cursor: McpKey;

  beforeEach(() => {
    askKey = true;
    keys = [(claude = keyOf('Claude Desktop')), (cursor = keyOf('Cursor'))];
  });

  it('answers each key alone, and gives everything else a bare 401 before a server is built', async () => {
    expect((await ask({ key: claude.key })).status).toBe(200);
    expect((await ask({ key: cursor.key })).status).toBe(200);
    expect(used).toEqual(['Claude Desktop', 'Cursor']);
    built = 0;
    const refused: Asked[] = [
      {},
      { key: newAccessKey() },
      { key: `${claude.key}x` },
      { key: claude.key + cursor.key },
      { authorization: claude.key },
      { authorization: `Basic ${claude.key}` },
      { authorization: 'Bearer ' },
      { path: `/mcp?key=${claude.key}` },
      { path: '/other' },
      { headers: { Origin: 'https://evil.example' } },
      ...['GET', 'DELETE', 'OPTIONS', 'PUT'].map((method) => ({ method })),
    ];
    for (const one of refused) {
      expect(await ask(one), JSON.stringify(Object.keys(one))).toEqual({ status: 401, body: '' });
    }
    expect([built, used.length]).toEqual([0, 2]);
  });

  it('lets nobody in with an empty list or by a key that cannot be read, and the readable one still works', async () => {
    keys = [{ ...claude, key: '' }, cursor];
    expect((await ask({ authorization: 'Bearer ' })).status).toBe(401);
    expect((await ask({ key: cursor.key })).status).toBe(200);
    keys = [];
    expect((await ask({ key: cursor.key })).status).toBe(401);
  });

  it('ends only the connections of the removed key, and refuses it from then on', async () => {
    const [gone, stays] = [await openRequest(claude.key), await openRequest(cursor.key)];
    keys = [cursor];
    await transport.start(port);
    await gone.closed;
    const answered = new Promise<string>((resolve) => stays.socket.once('data', (data) => resolve(String(data))));
    stays.socket.write(LIST);
    expect(await answered).toContain('200 OK');
    stays.socket.destroy();
    expect((await ask({ key: claude.key })).status).toBe(401);
  });

  it('refuses a replaced key on a connection that stays open, before the settings are applied', async () => {
    const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
    try {
      expect((await ask({ agent, key: claude.key })).status).toBe(200);
      keys = [keyOf('Claude Desktop'), cursor];
      expect((await ask({ agent, key: claude.key })).status).toBe(401);
      expect((await ask({ agent, key: keys[0].key })).status).toBe(200);
    } finally {
      agent.destroy();
    }
  });

  it('ends what was let in without a key once one is asked for', async () => {
    askKey = false;
    const open = await openRequest();
    askKey = true;
    await transport.start(port);
    await open.closed;
  });

  it('tells a tool the name of the key and the place the program says it works in', async () => {
    const heard: unknown[] = [];
    duringCall = async () => heard.push(toolCaller());
    await ask({ key: cursor.key, headers: { 'X-Drey-Folder': encodeURIComponent('C:\\Küche\\100% share'), 'X-Drey-Branch': 'share%2Fpicture' } });
    await ask({ key: cursor.key, headers: { 'X-Drey-Folder': '%E0%A4', 'X-Drey-Branch': 'main%0AAccept' } });
    expect(heard).toEqual([
      { program: 'Cursor', folder: 'C:\\Küche\\100% share', branch: 'share/picture' },
      { program: 'Cursor', folder: null, branch: null },
    ]);
    expect(toolCaller()).toBeUndefined();
  });

  it('lets nobody in for the place it names', async () => {
    const refused = await ask({ headers: { 'X-Drey-Folder': encodeURIComponent('C:\\Küche') } });
    expect(refused.status).toBe(401);
  });

  it('names the program that asks by its key, and a yes no longer counts once the key is gone', async () => {
    const asked: unknown[] = [];
    const answers: unknown[] = [];
    let meanwhile = (): void => undefined;
    duringCall = async () => {
      await new Promise((resolve) => setTimeout(resolve, 1));
      answers.push(await askForCaller(async (named) => (asked.push(named), meanwhile(), true)).catch((error: Error) => error.message));
    };
    await ask({ key: cursor.key });
    meanwhile = () => (keys = [cursor]);
    await ask({ key: claude.key });
    askKey = false;
    await ask();
    expect(asked).toEqual([{ program: 'Cursor' }, { program: 'Claude Desktop' }, { program: null }]);
    expect(answers).toEqual([true, expect.stringContaining('lost its access'), true]);
    expect(await askForCaller(async (named) => Object.keys(named).length === 0)).toBe(true);
  });

  it('writes no key to the log', async () => {
    const said: string[] = [];
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(console, level).mockImplementation((...args) => void said.push(args.map(String).join(' '))));
    try {
      const wrong = newAccessKey();
      await ask({ key: claude.key });
      await ask({ key: wrong });
      await ask({ key: claude.key, headers: { 'Content-Type': 'text/plain' } });
      expect(said.filter((line) => line.includes(claude.key) || line.includes(wrong))).toEqual([]);
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
  });
});
