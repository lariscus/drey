import { EventEmitter } from 'node:events';
import * as fs from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { placeSaid } from './place-said';

/**
 * The bridge is a script a foreign client starts with `node`: it reads stdin when it is loaded. Here its reader is
 * an emitter, and the endpoint a server that answers everything or a port nobody listens on.
 */
const stdin = new EventEmitter();
vi.mock('node:readline', () => ({ createInterface: () => stdin }));

/** Hears every file the bridge opens or asks about. */
const opens = vi.hoisted((): { told: ((file: string, how: 'ask' | 'read') => void) | null } => ({ told: null }));
vi.mock('node:fs', async (original) => {
  const real = await original<typeof import('node:fs')>();
  const heard = <A extends unknown[], R>(run: (...args: A) => R, how: 'ask' | 'read' = 'ask') => (...args: A): R => (opens.told?.(String(args[0]), how), run(...args));
  return { ...real, statSync: heard(real.statSync), lstatSync: heard(real.lstatSync), readFileSync: heard(real.readFileSync, 'read') };
});

const REQUEST = '{"jsonrpc":"2.0","id":7,"method":"tools/list"}';
const NOTIFICATION = '{"jsonrpc":"2.0","method":"notifications/initialized"}';
const REPLY = '{"jsonrpc":"2.0","id":3,"result":{}}';

let server: http.Server | null = null;

async function listen(answer: string): Promise<number> {
  server = http.createServer((_req, res) => res.end(answer));
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  return (server.address() as AddressInfo).port;
}

/** An endpoint that asks for `key`, and what it was sent. */
async function listenFor(key: string): Promise<{ port: number; sent: (string | undefined)[] }> {
  const sent: (string | undefined)[] = [];
  server = http.createServer((req, res) => {
    sent.push(req.headers.authorization);
    res.writeHead(req.headers.authorization === `Bearer ${key}` ? 200 : 401).end(req.headers.authorization === `Bearer ${key}` ? '{"jsonrpc":"2.0","id":7,"result":{}}' : '');
  });
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  return { port: (server.address() as AddressInfo).port, sent };
}

async function closed(): Promise<void> {
  await new Promise<void>((resolve) => (server === null ? resolve() : server.close(() => resolve())));
  server = null;
}

/** What the bridge writes for these lines, then for two more requests: by the second answer the line's own has been written. */
async function answersTo(port: number, lines: readonly string[]): Promise<unknown[]> {
  const written: unknown[] = [];
  vi.resetModules();
  stdin.removeAllListeners();
  vi.stubEnv('DREY_MCP_PORT', String(port));
  const out = vi.spyOn(process.stdout, 'write').mockImplementation((text) => written.push(JSON.parse(String(text))) > 0);
  try {
    await import('./stdio-bridge.js');
    for (const line of lines) {
      stdin.emit('line', line);
      for (const through of [REQUEST, REQUEST]) {
        const before = written.length;
        stdin.emit('line', through);
        await vi.waitFor(() => expect(written.length).toBeGreaterThan(before));
      }
    }
  } finally {
    out.mockRestore();
  }
  return written;
}

const idsOf = (answers: readonly unknown[]): unknown[] => answers.map((answer) => (Array.isArray(answer) ? answer.map((one: { id: unknown }) => one.id) : (answer as { id: unknown }).id));

describe('the stdio bridge', () => {
  afterEach(async () => {
    vi.unstubAllEnvs();
    await closed();
  });

  it('gives a notification and a reply no answer when Drey is not there, and a request its error', async () => {
    const port = await listen('');
    await closed();

    expect(idsOf(await answersTo(port, [NOTIFICATION, REPLY]))).toEqual([7, 7, 7, 7]);
  });

  it('answers the requests of a batch only, and a line that is not JSON without an id', async () => {
    const port = await listen('');
    await closed();

    const batch = idsOf(await answersTo(port, [`[${REQUEST},${NOTIFICATION}]`]));
    expect(batch).toHaveLength(3);
    expect(batch).toContainEqual([7]);
    const broken = idsOf(await answersTo(port, ['{broken']));
    expect(broken).toHaveLength(3);
    expect(broken).toContain(null);
  });

  it('passes no error on that the endpoint answers to a notification', async () => {
    const port = await listen('{"jsonrpc":"2.0","id":null,"error":{"code":-32000,"message":"no"}}');

    expect(await answersTo(port, [NOTIFICATION])).toHaveLength(2);
  });

  it('sends the folder it was started in and the branch checked out there, also in a worktree', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-bridge-'));
    const repo = path.join(root, 'Küche');
    const tree = path.join(root, 'cookbook-share');
    const deep = path.join(tree, 'src');
    fs.mkdirSync(path.join(repo, '.git', 'worktrees', 'share'), { recursive: true });
    fs.mkdirSync(deep, { recursive: true });
    fs.writeFileSync(path.join(repo, '.git', 'HEAD'), 'ref: refs/heads/main\n');
    fs.writeFileSync(path.join(repo, '.git', 'worktrees', 'share', 'HEAD'), 'ref: refs/heads/share/picture\n');
    fs.writeFileSync(path.join(tree, '.git'), `gitdir: ${path.join(repo, '.git', 'worktrees', 'share')}\n`);
    const said: unknown[] = [];
    server = http.createServer((req, res) => (said.push(placeSaid(req.headers)), res.end('{"jsonrpc":"2.0","id":7,"result":{}}')));
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;
    const cwd = vi.spyOn(process, 'cwd');
    try {
      for (const folder of [repo, deep]) {
        cwd.mockReturnValue(folder);
        await answersTo(port, [REQUEST]);
      }
      fs.writeFileSync(path.join(repo, '.git', 'worktrees', 'share', 'HEAD'), '0123456789012345678901234567890123456789\n');
      await answersTo(port, [REQUEST]);
    } finally {
      cwd.mockRestore();
      fs.rmSync(root, { recursive: true, force: true });
    }
    expect([said[0], said[3], said[6]]).toEqual([
      { folder: repo, branch: 'main' },
      { folder: deep, branch: 'share/picture' },
      { folder: deep, branch: null },
    ]);
  });

  it('leaves out a branch too long for a header, and answers when Drey says nothing', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-bridge-'));
    fs.mkdirSync(path.join(root, '.git'));
    fs.writeFileSync(path.join(root, '.git', 'HEAD'), `ref: refs/heads/${'x'.repeat(20_000)}\n`);
    const said: unknown[] = [];
    let status = 200;
    server = http.createServer((req, res) => (said.push(placeSaid(req.headers)), res.writeHead(status).end(status === 200 ? '{"jsonrpc":"2.0","id":7,"result":{}}' : '')));
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(root);
    try {
      expect(await answersTo(port, [REQUEST])).toContainEqual({ jsonrpc: '2.0', id: 7, result: {} });
      expect(said[0]).toEqual({ folder: root, branch: null });
      status = 431;
      expect((await answersTo(port, [NOTIFICATION, REQUEST]))[0]).toMatchObject({ id: 7, error: { message: expect.stringContaining('431') } });
    } finally {
      cwd.mockRestore();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('opens nothing on another computer for the branch, whatever the folder names', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-bridge-'));
    const away = String.raw`\\drey-test.invalid\share\repo`;
    fs.writeFileSync(path.join(root, '.git'), `gitdir: ${away}\n`);
    const linked = path.join(root, 'linked');
    const target = path.join(root, 'target');
    fs.mkdirSync(linked);
    fs.mkdirSync(target);
    fs.writeFileSync(path.join(target, 'HEAD'), 'ref: refs/heads/elsewhere\n');
    fs.symlinkSync(target, path.join(linked, 'way'), 'junction');
    fs.writeFileSync(path.join(linked, '.git'), 'gitdir: way\n');
    const deeper = path.join(root, 'deeper');
    fs.mkdirSync(deeper);
    fs.mkdirSync(path.join(target, 'x'));
    fs.writeFileSync(path.join(target, 'x', 'HEAD'), 'ref: refs/heads/elsewhere\n');
    fs.symlinkSync(target, path.join(deeper, 'sub'), 'junction');
    fs.writeFileSync(path.join(deeper, '.git'), 'gitdir: sub/x\n');
    const whole = path.join(root, 'whole');
    fs.mkdirSync(whole);
    fs.symlinkSync(target, path.join(whole, '.git'), 'junction');
    const said: { branch: string | null }[] = [];
    server = http.createServer((req, res) => (said.push(placeSaid(req.headers)), res.end('{"jsonrpc":"2.0","id":7,"result":{}}')));
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const cwd = vi.spyOn(process, 'cwd');
    const opened = new Set<string>();
    const read = new Set<string>();
    opens.told = (file, how) => (opened.add(file), how === 'read' && read.add(file));
    try {
      for (const folder of [root, linked, deeper, whole]) {
        cwd.mockReturnValue(folder);
        await answersTo((server.address() as AddressInfo).port, [REQUEST]);
      }
    } finally {
      opens.told = null;
      cwd.mockRestore();
      fs.rmSync(root, { recursive: true, force: true });
    }
    expect([...opened].filter((file) => /^[\\/]{2}/.test(file))).toEqual([]);
    expect([...opened]).toContain(path.join(root, '.git'));
    const throughLink = [path.join(linked, 'way'), path.join(deeper, 'sub'), path.join(whole, '.git')].map((link) => link + path.sep);
    expect([...opened].filter((file) => throughLink.some((link) => file.startsWith(link)))).toEqual([]);
    expect(read.has(path.join(whole, '.git'))).toBe(false);
    expect(said.map(({ branch }) => branch).filter((branch) => branch !== null)).toEqual([]);
  });

  it('sends the key of its environment, and says so when it is refused', async () => {
    const { port, sent } = await listenFor('right-key');
    vi.stubEnv('DREY_MCP_KEY', 'right-key');
    expect(await answersTo(port, [REQUEST])).toContainEqual({ jsonrpc: '2.0', id: 7, result: {} });
    expect(new Set(sent)).toEqual(new Set(['Bearer right-key']));

    vi.stubEnv('DREY_MCP_KEY', 'old-key');
    const refused = await answersTo(port, [REQUEST]);
    expect(refused).toHaveLength(3);
    expect(refused[0]).toMatchObject({ id: 7, error: { message: expect.stringContaining('refused the key') } });
    expect(JSON.stringify(refused)).not.toContain('old-key');
    vi.stubEnv('DREY_MCP_KEY', '');
    await answersTo(port, [REQUEST]);
    expect(sent.at(-1)).toBeUndefined();
  });
});
