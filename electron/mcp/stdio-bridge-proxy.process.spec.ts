import { spawn } from 'node:child_process';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

/** Node reads the proxies of its environment when it starts, so the bridge runs as a program of its own here. */
const servers: http.Server[] = [];

async function answering(asked: unknown[]): Promise<number> {
  const server = http.createServer((req, res) => (asked.push([req.url, req.headers.authorization]), res.end('{"jsonrpc":"2.0","id":7,"result":{}}')));
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return (server.address() as AddressInfo).port;
}

describe('the stdio bridge under a proxy', () => {
  afterEach(async () => {
    await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))));
  });

  it('sends the key to Drey and to no proxy its environment names', async () => {
    const drey: unknown[] = [];
    const proxy: unknown[] = [];
    const [port, through] = [await answering(drey), await answering(proxy)];
    const env = { ...process.env, NODE_USE_ENV_PROXY: '1', HTTP_PROXY: `http://127.0.0.1:${through}`, NO_PROXY: '', DREY_MCP_PORT: String(port), DREY_MCP_KEY: 'right-key' };
    const bridge = spawn(process.execPath, [path.join(__dirname, 'stdio-bridge.ts')], { env, stdio: ['pipe', 'pipe', 'ignore'] });
    const ended = new Promise((resolve) => bridge.once('close', resolve));
    try {
      const answer = new Promise<string>((resolve) => bridge.stdout.once('data', (text) => resolve(String(text))));
      bridge.stdin.write('{"jsonrpc":"2.0","id":7,"method":"tools/list"}\n');
      expect(JSON.parse(await answer)).toMatchObject({ id: 7, result: {} });
    } finally {
      bridge.kill();
      await ended;
    }
    expect(proxy).toEqual([]);
    expect(drey).toEqual([['/mcp', 'Bearer right-key']]);
  });
});
