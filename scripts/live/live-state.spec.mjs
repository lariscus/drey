import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { realDeps } from './live-cli.mjs';
import {
  acceptTrial,
  appStarted,
  beginTrial,
  dismissFailure,
  emptyLiveState,
  liveSwitchKind,
  goBack,
  parseLiveState,
  rejectTrial,
  removableSlots,
  serviceDecision,
  serviceFromAfter,
  switchKind,
  trialFailed,
  trialUp,
} from './live-state.mjs';

const AT = '2026-12-20T10:00:00.000Z';
const base = () => ({ ...emptyLiveState(), current: 'aaaaaaaaa', serviceFrom: 'aaaaaaaaa' });

/** req-1012: the slot / trial / accept model over `live.json`. */
describe('the live state machine', () => {
  it('try -> ready -> accept: B becomes current, A the one rollback', () => {
    let s = beginTrial(base(), { build: 'bbbbbbbbb', at: AT, kind: 'app' });
    expect(s.trial).toMatchObject({ build: 'bbbbbbbbb', from: 'aaaaaaaaa', state: 'starting', kind: 'app' });
    s = trialUp(s, { app: { pid: 42, processStart: 't42' }, at: AT, serviceFrom: 'aaaaaaaaa' });
    expect(s.trial?.state).toBe('running');
    expect(s.app).toEqual({ build: 'bbbbbbbbb', pid: 42, processStart: 't42', startedAt: AT });
    s = acceptTrial(s);
    expect(s).toMatchObject({ current: 'bbbbbbbbb', previous: 'aaaaaaaaa', trial: null });
  });

  it('a trial that does not start falls back: no trial, the reason recorded, current unchanged', () => {
    const s = trialFailed(beginTrial(base(), { build: 'bbbbbbbbb', at: AT, kind: 'app' }), { code: 'exited', reason: 'exited with code 1', log: 'C:/live/logs/b.log', at: AT });
    expect(s.trial).toBeNull();
    expect(s.current).toBe('aaaaaaaaa');
    expect(s.lastFailure).toEqual({ build: 'bbbbbbbbb', code: 'exited', reason: 'exited with code 1', log: 'C:/live/logs/b.log', at: AT });
    expect(dismissFailure(s).lastFailure).toBeNull();
  });

  it('reject records the build with its reason, tickets and titles; current stays', () => {
    const running = trialUp(beginTrial(base(), { build: 'bbbbbbbbb', at: AT, kind: 'app' }), { app: { pid: 1, processStart: 't1' }, at: AT, serviceFrom: 'aaaaaaaaa' });
    const s = rejectTrial(running, { reason: 'the editor loses text', at: AT, tickets: ['T-0012'], titles: ['Milestone 950 - x'] });
    expect(s.trial).toBeNull();
    expect(s.current).toBe('aaaaaaaaa');
    expect(s.rejected).toEqual([{ build: 'bbbbbbbbb', reason: 'the editor loses text', at: AT, tickets: ['T-0012'], titles: ['Milestone 950 - x'] }]);
  });

  it('back swaps to previous only once', () => {
    const accepted = acceptTrial(trialUp(beginTrial(base(), { build: 'bbbbbbbbb', at: AT, kind: 'app' }), { app: { pid: 1, processStart: 't1' }, at: AT, serviceFrom: 'aaaaaaaaa' }));
    const back = goBack(accepted);
    expect(back).toMatchObject({ current: 'aaaaaaaaa', previous: null });
    expect(() => goBack(back)).toThrow(/no previous build/);
  });

  it('accepting the next build deletes the older slot and takes the earlier rollback away', () => {
    const s1 = acceptTrial(trialUp(beginTrial(base(), { build: 'bbbbbbbbb', at: AT, kind: 'app-and-service' }), { app: { pid: 1, processStart: 't1' }, at: AT, serviceFrom: 'bbbbbbbbb' }));
    const s2 = acceptTrial(trialUp(beginTrial(s1, { build: 'ccccccccc', at: AT, kind: 'app-and-service' }), { app: { pid: 2, processStart: 't2' }, at: AT, serviceFrom: 'ccccccccc' }));
    expect(s2).toMatchObject({ current: 'ccccccccc', previous: 'bbbbbbbbb' });
    expect(removableSlots(s2, ['aaaaaaaaa', 'bbbbbbbbb', 'ccccccccc'])).toEqual(['aaaaaaaaa']);
  });

  it('accept never deletes the slot a live service runs from', () => {
    const s1 = acceptTrial(trialUp(beginTrial(base(), { build: 'bbbbbbbbb', at: AT, kind: 'app' }), { app: { pid: 1, processStart: 't1' }, at: AT, serviceFrom: 'aaaaaaaaa' }));
    const s2 = acceptTrial(trialUp(beginTrial(s1, { build: 'ccccccccc', at: AT, kind: 'app' }), { app: { pid: 2, processStart: 't2' }, at: AT, serviceFrom: 'aaaaaaaaa' }));
    expect(s2.serviceFrom).toBe('aaaaaaaaa');
    expect(removableSlots(s2, ['aaaaaaaaa', 'bbbbbbbbb', 'ccccccccc'])).toEqual([]);
  });

  it('refuses a second trial, a trial of the running build, and accept or reject without a running trial', () => {
    const trying = beginTrial(base(), { build: 'bbbbbbbbb', at: AT, kind: 'app' });
    expect(() => beginTrial(trying, { build: 'ccccccccc', at: AT, kind: 'app' })).toThrow(/trial of bbbbbbbbb is open/);
    expect(() => beginTrial(base(), { build: 'aaaaaaaaa', at: AT, kind: 'app' })).toThrow(/already the current build/);
    expect(() => acceptTrial(trying)).toThrow(/no running trial/);
    expect(() => rejectTrial(base(), { reason: '', at: AT, tickets: [], titles: [] })).toThrow(/no trial/);
  });

  it('a start records the app it launched', () => {
    expect(appStarted(base(), { build: 'aaaaaaaaa', app: { pid: 7, processStart: 't7' }, at: AT }).app).toEqual({ build: 'aaaaaaaaa', pid: 7, processStart: 't7', startedAt: AT });
  });

  it('reads an older or broken file as far as it can', () => {
    expect(parseLiveState('not json')).toEqual(emptyLiveState());
    expect(parseLiveState(JSON.stringify({ current: 'x', rejected: ['y'] })).rejected).toEqual([{ build: 'y', reason: '', at: '', tickets: [], titles: [] }]);
  });

  it('the ready and service timeouts come from live.json, 180 s and 120 s when unset or not a positive number', () => {
    expect(emptyLiveState().timeouts).toEqual({ readySeconds: 180, serviceSeconds: 120 });
    expect(parseLiveState(JSON.stringify({ timeouts: { readySeconds: 600 } })).timeouts).toEqual({ readySeconds: 600, serviceSeconds: 120 });
    expect(parseLiveState(JSON.stringify({ timeouts: { readySeconds: -1, serviceSeconds: 'x' } })).timeouts).toEqual({ readySeconds: 180, serviceSeconds: 120 });
  });

  it("the launcher waits as long as live.json says, and --timeout overrides the ready wait for one switch", () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'live-timeouts-'));
    try {
      writeFileSync(path.join(root, 'live.json'), JSON.stringify({ timeouts: { readySeconds: 600, serviceSeconds: 300 } }));
      expect(realDeps(root).timeouts).toEqual({ readyMs: 600_000, serviceMs: 300_000 });
      expect(realDeps(root, { timeoutSeconds: 30 }).timeouts).toEqual({ readyMs: 30_000, serviceMs: 300_000 });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('what a switch changes', () => {
  it('an equal Drey Service stamp switches the app only', () => {
    expect(switchKind('2026-12-01T00:00:00.000Z#abc', '2026-12-02T00:00:00.000Z#abc')).toBe('app');
    expect(switchKind('2026-12-01T00:00:00.000Z#abc', '2026-12-02T00:00:00.000Z#def')).toBe('app-and-service');
    expect(switchKind(null, '2026-12-02T00:00:00.000Z#def')).toBe('app-and-service');
  });

  it('app only: the service keeps running, live runs untouched', () => {
    expect(serviceDecision({ kind: 'app', serviceLive: true, liveRuns: ['r1'], force: false })).toEqual({ action: 'keep' });
  });

  it('app and service: stops the service when nothing runs, refuses naming the runs, --force stops anyway', () => {
    expect(serviceDecision({ kind: 'app-and-service', serviceLive: true, liveRuns: [], force: false })).toEqual({ action: 'stop' });
    expect(serviceDecision({ kind: 'app-and-service', serviceLive: true, liveRuns: ['T-0012 run 3'], force: false })).toEqual({ action: 'refuse', runs: ['T-0012 run 3'] });
    expect(serviceDecision({ kind: 'app-and-service', serviceLive: true, liveRuns: ['r1'], force: true })).toEqual({ action: 'stop' });
    expect(serviceDecision({ kind: 'app-and-service', serviceLive: false, liveRuns: [], force: false })).toEqual({ action: 'none' });
  });

  it('the service keeps running from its slot after an app-only switch; a stopped or absent one is started by the new build', () => {
    expect(serviceFromAfter({ action: 'keep' }, { before: 'aaaaaaaaa', target: 'bbbbbbbbb' })).toBe('aaaaaaaaa');
    expect(serviceFromAfter({ action: 'stop' }, { before: 'aaaaaaaaa', target: 'bbbbbbbbb' })).toBe('bbbbbbbbb');
    expect(serviceFromAfter({ action: 'none' }, { before: 'aaaaaaaaa', target: 'bbbbbbbbb' })).toBe('bbbbbbbbb');
  });

  it('judges by the service that runs: its own stamp, and never app-only while it follows Drey', () => {
    const one = '2026-12-01T00:00:00.000Z#svc1';
    const two = '2026-12-02T00:00:00.000Z#svc2';
    expect(liveSwitchKind({ service: null, fromStamp: one, toStamp: one })).toBe('app');
    expect(liveSwitchKind({ service: { build: one, mode: 'background' }, fromStamp: one, toStamp: one })).toBe('app');
    expect(liveSwitchKind({ service: { build: two, mode: 'background' }, fromStamp: one, toStamp: one })).toBe('app-and-service');
    expect(liveSwitchKind({ service: { build: one, mode: 'with-drey' }, fromStamp: one, toStamp: one })).toBe('app-and-service');
  });
});
