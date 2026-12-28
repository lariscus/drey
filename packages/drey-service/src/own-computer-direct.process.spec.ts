import { spawn, type ChildProcess } from 'node:child_process';
import * as fs from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildSync } from 'esbuild';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const DREY = path.resolve(__dirname, '..', '..', '..');

/** Both programs of Drey, started as programs of their own: Node reads the proxies of its environment when it starts. */
describe('a program of Drey under a proxy', () => {
  const servers: http.Server[] = [];
  const own: unknown[] = [];
  const proxy: unknown[] = [];
  let dir = '';
  let port = 0;
  let program: ChildProcess | null = null;
  let ended: Promise<void> = Promise.resolve();
  let env: NodeJS.ProcessEnv = {};

  async function listen(asked: unknown[]): Promise<number> {
    const server = http.createServer((req, res) => (asked.push([req.url, req.headers.authorization]), res.end('{}')));
    server.on('connect', (req, socket) => (asked.push(['CONNECT', req.url]), socket.destroy()));
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return (server.address() as AddressInfo).port;
  }

  /** `file` as one script in the folder of this spec. */
  function built(file: string): string {
    const outfile = path.join(dir, `${path.basename(file, '.ts')}.js`);
    buildSync({ entryPoints: [path.join(DREY, file)], outfile, bundle: true, platform: 'node', format: 'cjs', external: ['electron', './main', './service-window/service-window-main'], logLevel: 'silent' });
    return outfile;
  }

  async function run(script: string, args: readonly string[]): Promise<void> {
    program = spawn(process.execPath, [script, ...args], { env, stdio: 'ignore' });
    ended = new Promise((resolve) => program?.once('close', () => resolve()));
    await ended;
  }

  beforeEach(async () => {
    own.length = 0;
    proxy.length = 0;
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-direct-'));
    port = await listen(own);
    env = { ...process.env, NODE_USE_ENV_PROXY: '1', HTTP_PROXY: `http://127.0.0.1:${await listen(proxy)}`, NO_PROXY: '' };
  });
  afterEach(async () => {
    program?.kill();
    await ended;
    await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('asks Drey Service with its key and no proxy hears of it', async () => {
    const lock = { v: 1, pid: 1, port, token: 'right-key', startedAt: '2026-12-28T10:00:00Z', build: 'b', home: dir, vaultPath: dir, components: {} };
    fs.writeFileSync(path.join(dir, 'service.lock'), JSON.stringify(lock));
    await run(built('packages/drey-service/src/service-entry.ts'), ['--status', '--home', dir]);
    expect(own).toEqual([['/health', 'Bearer right-key'], ['/status', 'Bearer right-key']]);
    expect(proxy).toEqual([]);
  });

  it('starts Drey itself with the same way to this computer, by each of its names', async () => {
    const boot = built('electron/boot.ts');
    fs.writeFileSync(path.join(dir, 'main.js'), `(async () => { for (const host of ['127.0.0.1', 'localhost', '[::1]']) await fetch('http://' + host + ':${port}/' + host, { headers: { authorization: 'right-key' } }).catch(() => null); })();`);
    await run(boot, []);
    expect(own).toContainEqual(['/127.0.0.1', 'right-key']);
    expect(proxy).toEqual([]);
  });
});
