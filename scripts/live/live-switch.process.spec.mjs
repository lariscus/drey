import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LiveHome } from './live-home.mjs';
import { LiveProcesses, pidAlive } from './live-proc.mjs';
import { emptyLiveState } from './live-state.mjs';
import { accept, reject, start, tryBuild } from './live-switch.mjs';

const STUB = path.join(path.dirname(fileURLToPath(import.meta.url)), 'live-stub-app.spec-support.mjs');
const STAMP = '2026-12-01T00:00:00.000Z#svc';

let root;
let home;
let procs;
const started = [];

function slot(sha, mode) {
  mkdirSync(home.slotDir(sha), { recursive: true });
  writeFileSync(path.join(home.slotDir(sha), 'slot.json'), JSON.stringify({ sha, serviceStamp: STAMP }));
  writeFileSync(path.join(home.slotDir(sha), 'stub.json'), JSON.stringify({ mode }));
}

/** Real processes (a Node stand-in per build) under a temp live home; Drey Service is a fake that never runs. */
function deps() {
  return {
    home,
    log: () => undefined,
    paths: { engineHome: path.join(root, 'engine'), userData: path.join(root, 'userdata') },
    service: { live: async () => null, liveRuns: async () => [], shutdown: async () => true },
    procs: {
      start: (slotDir, options) => {
        const result = procs.start(slotDir, options);
        started.push(result);
        return result;
      },
      running: (record) => procs.running(record),
      // The stand-in has no window to close: the clean close (WM_CLOSE) is replaced by ending that very process.
      stop: async (record) => {
        procs.kill(record);
        for (let i = 0; i < 40 && pidAlive(record.pid); i += 1) {
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        return !pidAlive(record.pid);
      },
      kill: (record) => procs.kill(record),
    },
    clock: { now: () => new Date().toISOString(), sleep: (ms) => new Promise((resolve) => setTimeout(resolve, Math.min(ms, 100))) },
    build: async () => {
      throw new Error('no builds in this spec');
    },
    repo: { workOf: async () => ({ tickets: [], titles: [] }) },
    timeouts: { readyMs: 8_000, serviceMs: 1_000 },
  };
}

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'live-process-'));
  home = new LiveHome(path.join(root, 'live'));
  procs = new LiveProcesses({ command: (slotDir) => ({ file: process.execPath, args: [STUB, slotDir] }), image: /^node$/i });
  home.write({ ...emptyLiveState(), current: 'aaaaaaaaa' });
  slot('aaaaaaaaa', 'ok');
});

afterEach(() => {
  for (const record of started.splice(0)) {
    procs.kill(record);
  }
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

/** req-1012: the switch flow with real processes under a temp live home. */
describe('the live launcher with real processes', () => {
  it('try -> ready -> accept: A is closed, B runs under the trial mark, accept keeps it', { timeout: 30_000 }, async () => {
    const a = (await start(deps())).app;
    expect(pidAlive(a.pid)).toBe(true);
    slot('bbbbbbbbb', 'ok');
    const result = await tryBuild(deps(), { target: 'bbbbbbbbb' });
    expect(result.outcome).toBe('running');
    expect(pidAlive(a.pid)).toBe(false);
    expect(JSON.parse(readFileSync(home.readyFile('bbbbbbbbb'), 'utf8')).trial).toBe('bbbbbbbbb');
    const accepted = accept(deps());
    expect(accepted).toMatchObject({ current: 'bbbbbbbbb', previous: 'aaaaaaaaa', trial: null });
    expect(pidAlive(accepted.app.pid)).toBe(true);
  });

  it('a build that exits at once falls back to A by itself, and the reason and log are recorded', { timeout: 30_000 }, async () => {
    await start(deps());
    slot('bbbbbbbbb', 'exit');
    const result = await tryBuild(deps(), { target: 'bbbbbbbbb' });
    expect(result.outcome).toBe('failed-to-start');
    const state = home.read();
    expect(state.lastFailure).toMatchObject({ build: 'bbbbbbbbb', reason: 'the app exited (code 3) before it was ready' });
    expect(state.app.build).toBe('aaaaaaaaa');
    expect(pidAlive(state.app.pid)).toBe(true);
  });

  it('a trial that never shows its window and never gets ready is ended and A comes back', { timeout: 30_000 }, async () => {
    await start(deps());
    slot('bbbbbbbbb', 'hang');
    const d = { ...deps(), timeouts: { readyMs: 1_500, serviceMs: 500 } };
    const result = await tryBuild(d, { target: 'bbbbbbbbb' });
    expect(result.reason).toBe('not ready within 2 s');
    expect(started.slice(-2).map((record) => pidAlive(record.pid))).toEqual([false, true]);
  });

  it('knows a process by pid, start time and image: a record of another start is not running and is never ended', { timeout: 30_000 }, async () => {
    const a = (await start(deps())).app;
    expect(typeof a.processStart).toBe('string');
    expect(procs.running(a)).toBe(true);
    const reused = { pid: a.pid, processStart: '2001-01-01T00:00:00.0000000Z' };
    expect(procs.running(reused)).toBe(false);
    procs.kill(reused);
    expect(await procs.stop(reused, 500)).toBe(true);
    expect(pidAlive(a.pid)).toBe(true);
    expect(procs.running({ ...a })).toBe(true);
    expect(new LiveProcesses({ image: /^electron$/i }).running(a)).toBe(false);
  });

  it('a plain start that never gets ready is left running: it is the build he works in', { timeout: 30_000 }, async () => {
    slot('aaaaaaaaa', 'hang');
    const d = { ...deps(), timeouts: { readyMs: 1_000, serviceMs: 500 } };
    const state = await start(d);
    expect(pidAlive(state.app.pid)).toBe(true);
    expect(state.lastFailure).toMatchObject({ code: 'current-not-ready' });
  });

  it('reject ends B and starts A again', { timeout: 30_000 }, async () => {
    await start(deps());
    slot('bbbbbbbbb', 'ok');
    const trial = await tryBuild(deps(), { target: 'bbbbbbbbb' });
    const back = await reject(deps(), { reason: 'slow' });
    expect(pidAlive(trial.state.app.pid)).toBe(false);
    expect(back.app.build).toBe('aaaaaaaaa');
    expect(pidAlive(back.app.pid)).toBe(true);
    expect(back.rejected[0]).toMatchObject({ build: 'bbbbbbbbb', reason: 'slow' });
  });

  it('a build the launcher starts after a reject carries no trial mark, though the launcher was started by the trial', { timeout: 30_000 }, async () => {
    await start(deps());
    slot('bbbbbbbbb', 'ok');
    await tryBuild(deps(), { target: 'bbbbbbbbb' });
    process.env.DREY_LIVE_TRIAL = 'bbbbbbbbb';
    try {
      await reject(deps(), { reason: '' });
    } finally {
      delete process.env.DREY_LIVE_TRIAL;
    }
    expect(JSON.parse(readFileSync(home.readyFile('aaaaaaaaa'), 'utf8')).trial).toBeNull();
  });
});
