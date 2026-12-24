import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { emptyLiveState } from './live-state.mjs';
import { fakeWorld, OTHER, SAME, slot as slotIn } from './live-switch.fake.mjs';
import { accept, back, reject, start, tryBuild } from './live-switch.mjs';

let root;
let deps;
let calls;

const slot = (sha, stamp) => slotIn(root, sha, stamp);

function world(options = {}) {
  ({ deps, calls } = fakeWorld(root, options));
  return deps;
}

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'live-switch-'));
  mkdirSync(path.join(root, 'engine'), { recursive: true });
  writeFileSync(path.join(root, 'engine', 'config.json'), '{"a":1}');
  slot('aaaaaaaaa', SAME);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

async function running(options) {
  world(options);
  deps.home.write({ ...emptyLiveState(), current: 'aaaaaaaaa' });
  await start(deps, {});
  return deps;
}

describe('the switches of the live home (req-1012)', () => {
  it('try with an equal service stamp: the app only, the service runs on, runs untouched, B under the trial mark', async () => {
    await running({ runs: ['T-0001 · r1'] });
    slot('bbbbbbbbb', SAME);
    const result = await tryBuild(deps, { target: 'bbbbbbbbb' });
    expect(result).toMatchObject({ outcome: 'running', kind: 'app' });
    expect(calls.shutdowns).toBe(0);
    expect(calls.started.at(-1)).toMatchObject({ sha: 'bbbbbbbbb', env: { DREY_LIVE_TRIAL: 'bbbbbbbbb', DREY_LIVE_BUILD: 'bbbbbbbbb' } });
    expect(deps.home.read()).toMatchObject({ current: 'aaaaaaaaa', serviceFrom: 'aaaaaaaaa', trial: { build: 'bbbbbbbbb', state: 'running' } });
    expect(deps.home.snapshotExists('bbbbbbbbb')).toBe(true);
  });

  it('try with another service stamp waits for running work: refused, nothing stopped', async () => {
    await running({ runs: ['T-0001 · r1'] });
    slot('bbbbbbbbb', OTHER);
    await expect(tryBuild(deps, { target: 'bbbbbbbbb' })).rejects.toThrow(/work is running: T-0001 · r1/);
    expect(calls.stopped).toEqual([]);
    expect(deps.home.read().trial).toBeNull();
  });

  it('try with another service stamp and nothing running stops the service; B starts its own', async () => {
    await running();
    slot('bbbbbbbbb', OTHER);
    expect(await tryBuild(deps, { target: 'bbbbbbbbb' })).toMatchObject({ outcome: 'running', kind: 'app-and-service' });
    expect(calls.shutdowns).toBe(1);
    expect(deps.home.read().serviceFrom).toBe('bbbbbbbbb');
  });

  it('a missing slot is built first', async () => {
    await running();
    await tryBuild(deps, { target: 'ccccccccc' });
    expect(calls.built).toEqual(['ccccccccc']);
    expect(calls.buildOptions).toEqual([{ force: false }]);
  });

  it('`--force` reaches the build of a missing slot, which refuses another lockfile without it', async () => {
    await running();
    await tryBuild(deps, { target: 'ccccccccc', force: true });
    expect(calls.buildOptions).toEqual([{ force: true }]);
  });

  it('a build that cannot start falls back to the current one by itself and records why', async () => {
    await running({ broken: ['bbbbbbbbb'] });
    slot('bbbbbbbbb', SAME);
    const result = await tryBuild(deps, { target: 'bbbbbbbbb' });
    expect(result).toMatchObject({ outcome: 'failed-to-start' });
    expect(result.reason).toMatch(/exited \(code 1\)/);
    const state = deps.home.read();
    expect(state).toMatchObject({ current: 'aaaaaaaaa', trial: null, app: { build: 'aaaaaaaaa' } });
    expect(state.lastFailure).toMatchObject({ build: 'bbbbbbbbb', code: 'exited' });
    expect(calls.started.map((s) => s.sha)).toEqual(['aaaaaaaaa', 'bbbbbbbbb', 'aaaaaaaaa']);
  });

  it('reject closes B, starts A, and records the reason with the tickets and titles', async () => {
    await running();
    slot('bbbbbbbbb', SAME);
    await tryBuild(deps, { target: 'bbbbbbbbb' });
    const state = await reject(deps, { reason: ' the editor loses text ' });
    expect(state).toMatchObject({ current: 'aaaaaaaaa', trial: null, app: { build: 'aaaaaaaaa' } });
    expect(state.rejected).toEqual([{ build: 'bbbbbbbbb', reason: 'the editor loses text', at: '2026-12-20T10:00:00.000Z', tickets: ['T-0012'], titles: ['Milestone 950 - x'] }]);
    expect(calls.shutdowns).toBe(0);
  });

  it('accept keeps the slot the live service runs from; back goes once to the previous build', async () => {
    await running();
    slot('bbbbbbbbb', SAME);
    await tryBuild(deps, { target: 'bbbbbbbbb' });
    accept(deps);
    slot('ccccccccc', SAME);
    await tryBuild(deps, { target: 'ccccccccc' });
    const accepted = accept(deps);
    expect(accepted).toMatchObject({ current: 'ccccccccc', previous: 'bbbbbbbbb', serviceFrom: 'aaaaaaaaa' });
    expect(deps.home.slots().sort()).toEqual(['aaaaaaaaa', 'bbbbbbbbb', 'ccccccccc']);
    const backed = await back(deps);
    expect(backed).toMatchObject({ current: 'bbbbbbbbb', previous: null });
    await expect(back(deps)).rejects.toThrow(/no previous build/);
  });

  it('accept of the next build removes the older slot once no service runs from it', async () => {
    await running();
    slot('bbbbbbbbb', OTHER);
    await tryBuild(deps, { target: 'bbbbbbbbb' });
    accept(deps);
    slot('ccccccccc', OTHER);
    await tryBuild(deps, { target: 'ccccccccc' });
    accept(deps);
    expect(deps.home.slots().sort()).toEqual(['bbbbbbbbb', 'ccccccccc']);
  });

  it('an app-only switch whose new app never adopts the running service falls back: a live service alone is no proof', async () => {
    await running({ noAdopt: ['bbbbbbbbb'] });
    slot('bbbbbbbbb', SAME);
    const result = await tryBuild(deps, { target: 'bbbbbbbbb' });
    expect(result).toMatchObject({ outcome: 'failed-to-start', kind: 'app' });
    expect(result.reason).toMatch(/Drey Service was not adopted or started/);
    expect(deps.home.read()).toMatchObject({ current: 'aaaaaaaaa', trial: null, app: { build: 'aaaaaaaaa' } });
  });

  it('a service another build started (a checkout) changes even when the two slots agree, and waits for its runs', async () => {
    world({ serviceLive: true, runs: ['T-0003 · r9'] });
    deps.service.live = async () => ({ pid: 1, build: OTHER });
    deps.home.write({ ...emptyLiveState(), current: 'aaaaaaaaa' });
    slot('bbbbbbbbb', SAME);
    await expect(tryBuild(deps, { target: 'bbbbbbbbb' })).rejects.toThrow(/work is running: T-0003 · r9/);
  });

  it('back is refused while a trial is open, and accept without a running trial', async () => {
    await running();
    slot('bbbbbbbbb', SAME);
    expect(() => accept(deps)).toThrow(/no running trial/);
    await tryBuild(deps, { target: 'bbbbbbbbb' });
    await expect(back(deps)).rejects.toThrow(/trial of bbbbbbbbb is open/);
  });

  it('a service that follows Drey is never kept across a switch: it would leave while the new build starts', async () => {
    world({ serviceLive: true, runs: ['T-0004 · r2'] });
    deps.service.live = async () => ({ pid: 1, build: SAME, mode: 'with-drey' });
    deps.home.write({ ...emptyLiveState(), current: 'aaaaaaaaa' });
    slot('bbbbbbbbb', SAME);
    await expect(tryBuild(deps, { target: 'bbbbbbbbb' })).rejects.toThrow(/work is running: T-0004 · r2/);
  });
});
