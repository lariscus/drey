import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LiveHome } from './live-home.mjs';
import { emptyLiveState } from './live-state.mjs';
import { liveStatus } from './live-status.mjs';

const SAME = '2026-12-01T00:00:00.000Z#svc1';
let root;
let home;

function slot(sha) {
  mkdirSync(home.slotDir(sha), { recursive: true });
  writeFileSync(path.join(home.slotDir(sha), 'slot.json'), JSON.stringify({ sha, serviceStamp: SAME }));
}

const deps = (service, git = {}) => ({
  home,
  log: () => undefined,
  service: { live: async () => service },
  procs: { running: () => false },
  lock: { holder: () => null },
  git: { offerOrDiverged: async () => ({ offer: { head: 'bbbbbbbbb', titles: ['Milestone 950 - x'] }, diverged: null }), git: async () => '', ...git },
});

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'live-status-'));
  home = new LiveHome(root);
  home.write({ ...emptyLiveState(), current: 'aaaaaaaaa' });
  slot('aaaaaaaaa');
  slot('bbbbbbbbb');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** req-1012: what the rail and About say a switch changes is what the launcher then does. */
describe('the status the app shows', () => {
  it('names an app-only switch only while the running service is of the same code and outlives Drey', async () => {
    expect((await liveStatus(deps({ pid: 1, build: SAME, mode: 'background' }))).offer).toMatchObject({ head: 'bbbbbbbbb', kind: 'app', built: true });
    expect((await liveStatus(deps(null))).offer.kind).toBe('app');
    expect((await liveStatus(deps({ pid: 1, build: SAME, mode: 'with-drey' }))).offer.kind).toBe('app-and-service');
    expect((await liveStatus(deps({ pid: 1, build: '2026-11-01T00:00:00.000Z#old', mode: 'background' }))).offer.kind).toBe('app-and-service');
  });

  it('names the launcher at work, the newest gated head that went another way, and a failed read by its code only', async () => {
    const held = { ...deps(null), lock: { holder: () => ({ pid: 7, command: 'try', at: 'x' }) } };
    expect((await liveStatus(held)).launcher).toEqual({ pid: 7, command: 'try', at: 'x' });
    const diverged = await liveStatus(deps(null, { offerOrDiverged: async () => ({ offer: null, diverged: 'eeeeeeeee' }) }));
    expect(diverged).toMatchObject({ offer: null, offerDiverged: 'eeeeeeeee', offerError: null });
    const failed = await liveStatus(deps(null, { offerOrDiverged: async () => Promise.reject(new Error('fatal: bad revision C:/secret')) }));
    expect(failed).toMatchObject({ offer: null, offerError: 'git-failed' });
  });
});
