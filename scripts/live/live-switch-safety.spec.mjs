import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { emptyLiveState } from './live-state.mjs';
import { fakeWorld, OTHER, SAME, slot as slotIn } from './live-switch.fake.mjs';
import { back, clearTrial, reject, start, tryBuild } from './live-switch.mjs';

let root;
let deps;
let calls;
let alive;

const slot = (sha, stamp) => slotIn(root, sha, stamp);
const engineConfig = () => readFileSync(path.join(root, 'engine', 'config.json'), 'utf8');

function world(options = {}) {
  ({ deps, calls, alive } = fakeWorld(root, options));
  return deps;
}

async function running(options) {
  world(options);
  deps.home.write({ ...emptyLiveState(), current: 'aaaaaaaaa' });
  await start(deps, {});
}

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'live-safety-'));
  mkdirSync(path.join(root, 'engine'), { recursive: true });
  writeFileSync(path.join(root, 'engine', 'config.json'), '{"a":1}');
  slot('aaaaaaaaa', SAME);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** req-1012, the fix round of the review: what the first real switch must not do. */
describe('nothing is ever restored by itself (1)', () => {
  it('a trial that fails, and a current build that is slow afterwards, leave the live data as they are', async () => {
    await running({ broken: ['bbbbbbbbb'] });
    slot('bbbbbbbbb', SAME);
    const startApp = deps.procs.start;
    deps.procs.start = (slotDir, options) => {
      writeFileSync(path.join(root, 'engine', 'config.json'), '{"a":2}');
      return startApp(slotDir, options);
    };
    await tryBuild(deps, { target: 'bbbbbbbbb' });
    expect(engineConfig()).toBe('{"a":2}');
    expect(deps.home.read().lastFailure).not.toHaveProperty('restored');
  });

  it('keeps the two newest snapshots as passive copies and records where the user data really lies', async () => {
    await running();
    let tick = 0;
    deps.clock.now = () => new Date(Date.UTC(2026, 11, 20, 10, 0, (tick += 1))).toISOString();
    for (const sha of ['bbbbbbbbb', 'ccccccccc', 'ddddddddd']) {
      slot(sha, SAME);
      await tryBuild(deps, { target: sha });
      await reject(deps, {});
    }
    expect(deps.home.snapshots().map((s) => s.sha).sort()).toEqual(['ccccccccc', 'ddddddddd']);
    expect(deps.home.read().userData).toBe(path.join(root, 'real-userdata'));
  });
});

describe('he never ends up without a Drey (3, 7)', () => {
  it('a snapshot that fails after Drey closed: the switch is called off, the current build starts again, why is kept', async () => {
    await running({ snapshotFails: true });
    slot('bbbbbbbbb', SAME);
    expect(await tryBuild(deps, { target: 'bbbbbbbbb' })).toMatchObject({ outcome: 'called-off' });
    expect(deps.home.read()).toMatchObject({ current: 'aaaaaaaaa', trial: null, app: { build: 'aaaaaaaaa' }, lastFailure: { build: 'bbbbbbbbb', code: 'switch-failed' } });
    expect(alive.size).toBe(1);
  });

  it('a service that does not stop: called off, the current build again', async () => {
    await running({ shutdownFails: true });
    slot('bbbbbbbbb', OTHER);
    expect(await tryBuild(deps, { target: 'bbbbbbbbb' })).toMatchObject({ outcome: 'called-off' });
    expect(deps.home.read()).toMatchObject({ app: { build: 'aaaaaaaaa' }, lastFailure: { code: 'service-not-stopped' } });
    expect(alive.size).toBe(1);
  });

  it('a run that started while Drey closed calls the switch off before the service stops', async () => {
    await running({ runsAfterClose: ['T-0009 · r3'] });
    slot('bbbbbbbbb', OTHER);
    expect(await tryBuild(deps, { target: 'bbbbbbbbb' })).toMatchObject({ outcome: 'called-off' });
    expect(calls.shutdowns).toBe(0);
    expect(deps.home.read()).toMatchObject({ app: { build: 'aaaaaaaaa' }, trial: null, lastFailure: { code: 'runs-started' } });
    expect(alive.size).toBe(1);
  });

  it('reject and back start a Drey even when the service will not stop', async () => {
    await running();
    slot('bbbbbbbbb', OTHER);
    await tryBuild(deps, { target: 'bbbbbbbbb' });
    deps.service.shutdown = async () => false;
    const rejected = await reject(deps, { reason: 'x' });
    expect(rejected).toMatchObject({ trial: null, app: { build: 'aaaaaaaaa' }, lastFailure: { code: 'service-not-stopped' } });
    expect(rejected.rejected.map((r) => r.build)).toEqual(['bbbbbbbbb']);
    expect(alive.size).toBe(1);
    slot('ccccccccc', SAME);
    deps.home.write({ ...deps.home.read(), previous: 'ccccccccc', lastFailure: null });
    const backed = await back(deps);
    expect(backed).toMatchObject({ current: 'aaaaaaaaa', previous: 'ccccccccc', app: { build: 'aaaaaaaaa' }, lastFailure: { code: 'service-not-stopped' } });
    expect(alive.size).toBe(1);
  });

  it('back to a build that does not start puts him back on the one he came from', async () => {
    await running({ broken: ['eeeeeeeee'] });
    slot('eeeeeeeee', SAME);
    deps.home.write({ ...deps.home.read(), previous: 'eeeeeeeee' });
    const state = await back(deps);
    expect(state).toMatchObject({ current: 'aaaaaaaaa', previous: 'eeeeeeeee', app: { build: 'aaaaaaaaa' }, lastFailure: { build: 'eeeeeeeee', code: 'back-failed' } });
    expect(alive.size).toBe(1);
  });

  it('start settles an open trial: refused while its app runs, cleared as interrupted once it is gone', async () => {
    await running();
    slot('bbbbbbbbb', SAME);
    await tryBuild(deps, { target: 'bbbbbbbbb' });
    await expect(start(deps, {})).rejects.toMatchObject({ code: 'trial-running' });
    alive.clear();
    const state = await start(deps, {});
    expect(state).toMatchObject({ current: 'aaaaaaaaa', trial: null, app: { build: 'aaaaaaaaa' }, lastFailure: { build: 'bbbbbbbbb', code: 'interrupted' } });
  });

  it('a stuck trial is cleared, or rejected with a reason, without touching any process', async () => {
    await running();
    slot('bbbbbbbbb', SAME);
    deps.home.write({ ...deps.home.read(), trial: { build: 'bbbbbbbbb', from: 'aaaaaaaaa', startedAt: 'x', state: 'starting', kind: 'app' } });
    const rejected = await reject(deps, { reason: 'it never came up' });
    expect(rejected).toMatchObject({ trial: null, current: 'aaaaaaaaa', rejected: [{ build: 'bbbbbbbbb', reason: 'it never came up' }] });
    deps.home.write({ ...deps.home.read(), trial: { build: 'ccccccccc', from: 'aaaaaaaaa', startedAt: 'x', state: 'stopping', kind: 'app' } });
    expect(await clearTrial(deps)).toMatchObject({ trial: null, lastFailure: { build: 'ccccccccc', code: 'interrupted' } });
    expect(calls.stopped).toEqual([]);
  });
});

describe('no force kill of a start he may work in (4)', () => {
  it('a plain start that is not ready in time is left running and reported, never closed', async () => {
    world({ hang: ['aaaaaaaaa'] });
    deps.home.write({ ...emptyLiveState(), current: 'aaaaaaaaa' });
    const state = await start(deps, {});
    expect(calls.stopped).toEqual([]);
    expect(calls.killed).toEqual([]);
    expect(state).toMatchObject({ app: { build: 'aaaaaaaaa' }, lastFailure: { code: 'current-not-ready' } });
  });

  it('a trial whose window showed but that is slow runs on, with a warning: he rejects it from Drey', async () => {
    await running({ slow: ['bbbbbbbbb'] });
    slot('bbbbbbbbb', SAME);
    const result = await tryBuild(deps, { target: 'bbbbbbbbb' });
    expect(result).toMatchObject({ outcome: 'running', warning: { code: 'not-ready' } });
    expect(deps.home.read().trial).toMatchObject({ build: 'bbbbbbbbb', state: 'running', warning: { code: 'not-ready' } });
    expect(calls.killed).toEqual([]);
    expect(calls.stopped).toEqual([101]);
  });

  it('a trial that never showed its window gets the clean close, and /F only when it ignores it', async () => {
    await running({ hang: ['bbbbbbbbb', 'ccccccccc'], stubborn: ['ccccccccc'] });
    slot('bbbbbbbbb', SAME);
    expect(await tryBuild(deps, { target: 'bbbbbbbbb' })).toMatchObject({ outcome: 'failed-to-start' });
    expect(calls.stopped).toEqual([101, 102]);
    expect(calls.killed).toEqual([]);
    slot('ccccccccc', SAME);
    await tryBuild(deps, { target: 'ccccccccc' });
    expect(calls.killed).toEqual([104]);
  });
});

describe('pid identity (6)', () => {
  it('a recorded app whose pid now names another process is not running: never closed, a new one is started', async () => {
    await running();
    const state = deps.home.read();
    deps.home.write({ ...state, app: { ...state.app, processStart: 'some other start' } });
    await start(deps, {});
    expect(calls.stopped).toEqual([]);
    expect(calls.started.map((s) => s.sha)).toEqual(['aaaaaaaaa', 'aaaaaaaaa']);
  });
});
