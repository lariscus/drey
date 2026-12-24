import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() } }));

import { liveActionOf } from '../ipc';
import { HAND_OVER_GRACE_MS, LiveBuilds, liveArgsOf, type LiveBuildsDeps } from './live-builds';
import { LiveReady } from './live-ready';

let home: string;
beforeEach(() => {
  home = mkdtempSync(path.join(os.tmpdir(), 'live-main-'));
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

/** A spawn that records its calls and answers `status --json` with `reply`. */
function fakeSpawn(reply: string) {
  const calls: { command: string; args: readonly string[]; options: Record<string, unknown> }[] = [];
  const spawn = (command: string, args: readonly string[], options: Record<string, unknown>) => {
    calls.push({ command, args, options });
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), unref: vi.fn() });
    setTimeout(() => {
      child.stdout.emit('data', Buffer.from(reply));
      child.emit('exit', 0);
    }, 0);
    return child as never;
  };
  return { spawn: spawn as unknown as LiveBuildsDeps['spawn'], calls };
}

const env = (): Record<string, string> => ({ DREY_LIVE_HOME: home, DREY_LIVE_BUILD: 'aaaaaaaaa', PATH: 'x' });

/** A `status --json` answer: an offer of `bbbbbbbbb`, no launcher at work. */
const statusReply = (extra: Record<string, unknown> = {}): string =>
  JSON.stringify({ current: 'aaaaaaaaa', offer: { head: 'bbbbbbbbb' }, slots: ['aaaaaaaaa'], launcher: null, ...extra });

/** req-1012: the running build's side of the live home. */
describe('LiveBuilds', () => {
  it('is off without a live home', async () => {
    const live = new LiveBuilds({ env: {}, appPath: 'E:/slot', execPath: 'electron.exe' });
    expect(live.enabled).toBe(false);
    expect(await live.status()).toBeNull();
    expect(await live.run({ kind: 'accept' })).toEqual({ ok: false, error: 'not-live' });
  });

  it("reads the live home through its own slot's launcher, on its Electron as Node, and caches it", async () => {
    const fake = fakeSpawn(JSON.stringify({ current: 'aaaaaaaaa', offer: null }));
    const live = new LiveBuilds({ env: env(), appPath: 'E:/slot', execPath: 'electron.exe', spawn: fake.spawn });
    const status = await live.status();
    expect(status).toMatchObject({ current: 'aaaaaaaaa', self: 'aaaaaaaaa' });
    expect(fake.calls[0]).toMatchObject({ command: 'electron.exe', args: [path.join('E:/slot', 'scripts', 'live.mjs'), 'status', '--json', '--home', home] });
    expect((fake.calls[0]!.options['env'] as Record<string, string>)['ELECTRON_RUN_AS_NODE']).toBe('1');
    await live.status();
    expect(fake.calls).toHaveLength(1);
    await live.status(true);
    expect(fake.calls).toHaveLength(2);
  });

  it('hands a switch to a detached launcher process, never runs it itself', async () => {
    const fake = fakeSpawn(statusReply());
    const live = new LiveBuilds({ env: { ...env(), DREY_LIVE_TRIAL: 'aaaaaaaaa' }, appPath: 'E:/slot', execPath: 'electron.exe', spawn: fake.spawn });
    expect(await live.run({ kind: 'try', build: 'bbbbbbbbb' })).toEqual({ ok: true });
    const handOver = fake.calls.at(-1)!;
    expect(handOver.args).toEqual([path.join('E:/slot', 'scripts', 'live.mjs'), 'try', 'bbbbbbbbb', '--home', home]);
    expect(handOver.options['detached']).toBe(true);
    // It outlives this app: its working folder is the live home, never the slot being replaced.
    expect(handOver.options['cwd']).toBe(home);
    // None of this build's marks reach the launcher (it is told the home by `--home`).
    const launcherEnv = handOver.options['env'] as Record<string, string | undefined>;
    expect([launcherEnv['DREY_LIVE_HOME'], launcherEnv['DREY_LIVE_BUILD'], launcherEnv['DREY_LIVE_TRIAL']]).toEqual([undefined, undefined, undefined]);
  });

  it('tries only the offered build or one on disk, never any revision the renderer names', async () => {
    const live = new LiveBuilds({ env: env(), appPath: 'E:/slot', execPath: 'electron.exe', spawn: fakeSpawn(statusReply({ slots: ['ccccccccc'] })).spawn });
    expect(await live.run({ kind: 'try', build: 'deadbeef1' })).toEqual({ ok: false, error: 'not-offered' });
    expect(await live.run({ kind: 'try', build: 'ccccccccc' })).toEqual({ ok: true });
  });

  it('hands over one switch at a time: not while one is on its way, one was handed over moments ago, or a launcher works', async () => {
    let clock = 0;
    const live = new LiveBuilds({ env: env(), appPath: 'E:/slot', execPath: 'electron.exe', spawn: fakeSpawn(statusReply()).spawn, now: () => clock });
    const [first, second] = await Promise.all([live.run({ kind: 'accept' }), live.run({ kind: 'accept' })]);
    expect([first, second]).toEqual([{ ok: true }, { ok: false, error: 'busy' }]);
    expect(await live.run({ kind: 'accept' })).toEqual({ ok: false, error: 'busy' });
    clock = HAND_OVER_GRACE_MS + 1;
    expect(await live.run({ kind: 'accept' })).toEqual({ ok: true });
    const held = new LiveBuilds({ env: env(), appPath: 'E:/slot', execPath: 'electron.exe', spawn: fakeSpawn(statusReply({ launcher: { pid: 7, command: 'try', at: 'now' } })).spawn });
    expect(await held.run({ kind: 'reject', reason: '' })).toEqual({ ok: false, error: 'busy' });
  });

  it('says why a launcher could not be started as a code, the detail only in the log', async () => {
    const log = vi.fn();
    let calls = 0;
    const reply = fakeSpawn(statusReply()).spawn!;
    const spawn = ((command: string, args: readonly string[], options: Record<string, unknown>) => {
      calls += 1;
      if (calls > 1) {
        throw new Error('ENOENT electron.exe');
      }
      return (reply as unknown as (c: string, a: readonly string[], o: Record<string, unknown>) => unknown)(command, args, options);
    }) as unknown as LiveBuildsDeps['spawn'];
    const live = new LiveBuilds({ env: env(), appPath: 'E:/slot', execPath: 'electron.exe', spawn, log });
    expect(await live.run({ kind: 'back' })).toEqual({ ok: false, error: 'spawn-failed' });
    expect(log).toHaveBeenCalledWith(expect.stringContaining('ENOENT electron.exe'));
  });

  it('passes the reject reason as one argument, never through a shell', () => {
    expect(liveArgsOf({ kind: 'reject', reason: '  the editor; rm -rf  ' })).toEqual(['reject', '--reason', 'the editor; rm -rf']);
    expect(liveArgsOf({ kind: 'reject', reason: '--force' })).toEqual(['reject', '--reason', ' --force']);
    expect(liveArgsOf({ kind: 'reject', reason: '' })).toEqual(['reject']);
    expect(liveArgsOf({ kind: 'back' })).toEqual(['back']);
  });

  it('accepts only the actions of the contract from the renderer', () => {
    expect(liveActionOf({ kind: 'try', build: 'bbbbbbbbb' })).toEqual({ kind: 'try', build: 'bbbbbbbbb' });
    expect(liveActionOf({ kind: 'try', build: 'main; calc' })).toBeNull();
    expect(liveActionOf({ kind: 'reject', reason: 'x'.repeat(3000) })).toEqual({ kind: 'reject', reason: 'x'.repeat(2000) });
    expect(liveActionOf({ kind: 'clear' })).toEqual({ kind: 'clear' });
    expect(liveActionOf({ kind: 'start' })).toBeNull();
    expect(liveActionOf(null)).toBeNull();
  });
});

describe('LiveReady', () => {
  it('writes the marker once the window is shown and the plugins are loaded, naming the ones that failed', () => {
    const ready = new LiveReady({ home, build: 'aaaaaaaaa' }, () => 'C:/userdata');
    ready.pluginActivated('git', true);
    ready.pluginActivated('ocr', false);
    ready.rendererReady();
    const file = path.join(home, 'ready', 'aaaaaaaaa.json');
    expect(() => readFileSync(file)).toThrow();
    // The window showed: that much is known at once, so a slow trial is never killed.
    expect(JSON.parse(readFileSync(path.join(home, 'ready', 'aaaaaaaaa.shown.json'), 'utf8'))).toMatchObject({ pid: process.pid });
    ready.activationDone();
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ build: 'aaaaaaaaa', pid: process.pid, failedPlugins: ['ocr'], userData: 'C:/userdata' });
  });

  it('writes nothing without a live home', () => {
    const write = vi.fn();
    const ready = new LiveReady(null, () => '', write);
    ready.activationDone();
    ready.rendererReady();
    expect(write).not.toHaveBeenCalled();
  });
});
