import { promises as fsp } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LockFile } from './lock-file';

let dir: string;

beforeEach(async () => {
  dir = await fsp.mkdtemp(path.join(tmpdir(), 'lock-file-'));
});

afterEach(async () => {
  vi.restoreAllMocks();
  await fsp.rm(dir, { recursive: true, force: true });
});

it('a lock whose file could not be removed at the release is free for the next take', async () => {
  const file = path.join(dir, 'a.lock');
  const lock = new LockFile(file, { staleMs: 900_000 });
  expect(await lock.tryTake()).toBe(true);
  const held = vi.spyOn(fsp, 'rm').mockRejectedValue(Object.assign(new Error('held'), { code: 'EBUSY' }));
  await lock.release();
  held.mockRestore();
  expect(await lock.tryTake()).toBe(false); // it is broken at this look
  expect(await lock.tryTake()).toBe(true);
  await lock.release();
  expect(await fsp.readdir(dir)).toEqual([]);
});

it('a lock dated far ahead of the clock (it was set back) is broken like an old one', async () => {
  const file = path.join(dir, 'a.lock');
  await fsp.writeFile(file, JSON.stringify({ pid: process.pid, host: hostname(), at: Date.now() + 3_600_000, token: 'x' }), 'utf8');
  const lock = new LockFile(file, { staleMs: 900_000 });
  await lock.tryTake();
  expect(await lock.tryTake()).toBe(true);
});

it('a live holder keeps it', async () => {
  const file = path.join(dir, 'a.lock');
  const [one, other] = [new LockFile(file, { staleMs: 900_000 }), new LockFile(file, { staleMs: 900_000 })];
  expect(await one.tryTake()).toBe(true);
  expect([await other.tryTake(), await other.tryTake()]).toEqual([false, false]);
  await one.release();
  expect(await other.tryTake()).toBe(true);
  await other.release();
});

it('a stale lock that another one breaks this moment is left to it, so no fresh lock is ever removed', async () => {
  const file = path.join(dir, 'a.lock');
  const dead = JSON.stringify({ pid: 4242, host: hostname(), at: 0, token: 'dead' });
  await fsp.writeFile(file, dead, 'utf8');
  await fsp.writeFile(`${file}.taking`, '', 'utf8');
  const lock = new LockFile(file, { staleMs: 900_000 });
  expect(await lock.tryTake()).toBe(false);
  expect(await fsp.readFile(file, 'utf8')).toBe(dead);
  await fsp.rm(`${file}.taking`);
  await lock.tryTake();
  expect(await lock.tryTake()).toBe(true);
  expect(await fsp.readdir(dir)).toEqual(['a.lock']);
});
