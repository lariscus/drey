import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { holding, LauncherLock } from './live-lock.mjs';

let root;
beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'live-lock-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** Fake processes: `live` pids run with the start time `t<pid>`. */
function procsWith(live) {
  return {
    identity: (pid) => (live.includes(pid) ? { name: 'node', startedAt: `t${pid}` } : null),
    running: (record) => record !== null && live.includes(record.pid) && record.processStart === `t${record.pid}`,
  };
}

/** req-1012, fix round item 2: one launcher at a time. */
describe('the launcher lock', () => {
  it('a second launcher is refused, naming who holds the lock and since when', () => {
    const procs = procsWith([10, 20]);
    const first = new LauncherLock(root, { procs, pid: 10, now: () => '10:00' });
    first.acquire('try');
    const second = new LauncherLock(root, { procs, pid: 20 });
    expect(() => second.acquire('reject')).toThrow(/another launcher \(pid 10\) is running `try` since 10:00/);
    expect(second.holder()).toMatchObject({ pid: 10, command: 'try' });
    second.release();
    expect(second.holder()).not.toBeNull();
    first.release();
    expect(second.holder()).toBeNull();
    second.acquire('reject');
  });

  it('a lock whose holder is gone, or whose pid now runs another start, is stale and taken over', () => {
    writeFileSync(path.join(root, 'launcher.lock'), JSON.stringify({ pid: 10, processStart: 't10', command: 'try', at: 'x' }));
    expect(new LauncherLock(root, { procs: procsWith([20]), pid: 20 }).acquire('back')).toMatchObject({ pid: 20, command: 'back' });
    writeFileSync(path.join(root, 'launcher.lock'), JSON.stringify({ pid: 20, processStart: 'an older start', command: 'try', at: 'x' }));
    expect(new LauncherLock(root, { procs: procsWith([20, 30]), pid: 30 }).holder()).toBeNull();
  });

  it('is held for the whole command and given up after it, also when it fails', async () => {
    const lock = new LauncherLock(root, { procs: procsWith([10]), pid: 10 });
    let during = null;
    await holding(lock, 'accept', async () => {
      during = JSON.parse(readFileSync(path.join(root, 'launcher.lock'), 'utf8'));
    });
    expect(during).toMatchObject({ pid: 10, command: 'accept' });
    await expect(holding(lock, 'try', async () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    expect(lock.holder()).toBeNull();
  });
});
