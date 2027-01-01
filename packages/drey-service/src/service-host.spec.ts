import { mkdtempSync, rmSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RunningServicePart, ServicePart } from '../../../shared/plugin-api/service-part';
import { ServiceHost, type ServiceHostOptions } from './service-host';
import { readServiceLock } from './service-lock';
import { DreyPresence } from './drey-presence';
import { HOME_OWNER_KEY } from './home-owner';
import { fakePart, limitsOf, memorySettings } from './service-part.fake';

/** The shell alone, with invented parts: nothing in it knows Crew (Crew in the shell: `crew-service.spec.ts`). */
let home = '';
let host: ServiceHost | null = null;
let gone: Promise<number>;
let settings: Record<string, unknown>;

beforeEach(() => {
  home = mkdtempSync(path.join(os.tmpdir(), 'drey-shell-'));
  settings = { 'service.enabled': true };
});
afterEach(async () => {
  await host?.shutdown({ handover: false });
  host = null;
  rmSync(home, { recursive: true, force: true });
});

async function start(parts: readonly ServicePart[], over: Partial<ServiceHostOptions> = {}): Promise<ServiceHost> {
  let exit: (code: number) => void = () => undefined;
  gone = new Promise((resolve) => (exit = resolve));
  host = await ServiceHost.start({ home, vaultPath: null, config: memorySettings(settings), parts, build: 'b', idleMs: 60_000, tickMs: 20, exit, ...over });
  return host;
}

async function post(route: string, body: unknown = {}): Promise<number> {
  const lock = (await readServiceLock(home))!;
  return (await fetch(`http://127.0.0.1:${lock.port}${route}`, { method: 'POST', headers: { Authorization: `Bearer ${lock.token}` }, body: JSON.stringify(body) })).status;
}

describe('the shell of Drey Service', () => {
  it('runs without any part: a lock with no components, and it leaves after the idle span', async () => {
    await start([], { idleMs: 200 });
    expect(await readServiceLock(home)).toMatchObject({ pid: process.pid, vaultPath: '', components: {} });
    expect(await gone).toBe(0);
    expect(await readServiceLock(home)).toBeNull();
    host = null;
  });

  it('a part built into Drey and one of a plugin run side by side, each with its folder, and with one token', async () => {
    const calls: string[] = [];
    const parts = [fakePart('notes', calls), fakePart('agents', calls)];
    await start(parts);
    const lock = (await readServiceLock(home))!;
    expect(Object.keys(lock.components)).toEqual(['notes', 'agents']);
    expect(parts.map((part) => part.context!.dataFolder)).toEqual([path.join(home, 'parts', 'notes'), path.join(home, 'parts', 'agents')]);
    expect(parts.map((part) => part.context!.token)).toEqual([lock.token, lock.token]);
    // They start side by side; none is told ready before all have.
    expect([calls.slice(0, 2).sort(), calls.slice(2)]).toEqual([['agents:start', 'notes:start'], ['notes:ready', 'agents:ready']]);
  });

  it('remembers which part has the home, and starts no other with it', async () => {
    await start([fakePart('old', [], {}, { ownsHome: true })]);
    expect(settings).toMatchObject({ [HOME_OWNER_KEY]: 'old' });
    await host!.shutdown({ handover: false });
    await start([fakePart('eager', [], {}, { ownsHome: true }), fakePart('notes', [])]);
    expect((await readServiceLock(home))!.components).toMatchObject({ eager: { state: 'failed', detail: expect.stringContaining('"old"') }, notes: { state: 'running' } });
    expect(settings).toMatchObject({ [HOME_OWNER_KEY]: 'old' });
  });

  it('is reachable before a part is told ready', async () => {
    let found: unknown = null;
    await start([fakePart('notes', [], { ready: async () => void (found = await readServiceLock(home)) })]);
    expect(found).toMatchObject({ pid: process.pid });
  });

  it("the owner's quit ends the work, then stops; a handover leaves the work", async () => {
    const calls: string[] = [];
    await start([fakePart('agents', calls)]);
    calls.length = 0;
    await host!.shutdown({ handover: false });
    expect(calls).toEqual(['agents:end', 'agents:stop']);
    await start([fakePart('agents', calls)]);
    calls.length = 0;
    expect(await post('/shutdown', { handover: true, reason: 'newer-build' })).toBe(200);
    await gone;
    expect(calls).toEqual(['agents:handover:newer-build', 'agents:stop']);
    host = null;
  });

  it('through an update it stays without a Drey and its part may work, until a Drey is back or the time is up', async () => {
    let now = Date.now();
    let ticked: () => void = () => undefined;
    const looks = async (count: number): Promise<void> => {
      for (let i = 0; i < count; i++) {
        await new Promise<void>((resolve) => (ticked = resolve));
      }
    };
    settings = { 'service.enabled': false };
    const part = fakePart('agents', [], { tick: async () => ticked() });
    await start([part], { now: () => now, withDreyGraceMs: 1_000 });
    const old = new DreyPresence();
    old.be((await readServiceLock(home))!);
    await vi.waitFor(() => expect(host!.status().dreyClients).toBe(1));
    expect(await post('/update', { installer: process.pid })).toBe(200);
    old.leave();
    await vi.waitFor(() => expect(host!.status().dreyClients).toBe(0));
    now += 20 * 60_000;
    await looks(3);
    expect(part.context!.mayWork()).toBe(true);
    now += 11 * 60_000;
    expect(part.context!.mayWork()).toBe(false);
    await looks(2);
    now += 2_000;
    expect(await gone).toBe(0);
    host = null;
  });

  it('with Drey, it stays for a part whose work waits for a Drey that vanished, and leaves once that work is over', async () => {
    let now = Date.now();
    let waits = true;
    let ticked: () => void = () => undefined;
    const looks = async (count: number): Promise<void> => {
      for (let i = 0; i < count; i++) {
        await new Promise<void>((resolve) => (ticked = resolve));
      }
    };
    settings = { 'service.enabled': false };
    const part = fakePart('terminal', [], { tick: async () => ticked(), waitsForDrey: () => waits });
    await start([part], { now: () => now, withDreyGraceMs: 1_000, firstDreyWaitMs: 1_000 });
    now += 60 * 60_000;
    await looks(3);
    expect(part.context!.mayWork()).toBe(false);
    waits = false;
    await looks(2);
    now += 2_000;
    expect(await gone).toBe(0);
    host = null;
  });

  it('a part that does not start leaves the service up: the lock says which and why, and the window can ask for its log', async () => {
    const calls: string[] = [];
    const lines: string[] = [];
    await start([{ ...fakePart('agents', []), start: () => Promise.reject(new Error('no store')) }, fakePart('notes', calls)], { stdout: (line) => lines.push(line) });
    expect(await readServiceLock(home)).toMatchObject({ components: { agents: { state: 'failed', detail: 'no store' }, notes: { state: 'running' } }, parts: ['notes', 'agents'], partSessions: {} });
    expect(calls).toEqual(['notes:start', 'notes:ready']);
    expect(lines.some((line) => line.includes('error') && line.includes('agents did not start'))).toBe(true);
    expect(await post('/components/agents/start')).toBe(409);
  });

  it('a part that throws in its handover refuses it, and the service is as before: it ticks, and it can be quit', async () => {
    let ticks = 0;
    const boom = (): never => {
      throw new Error('boom');
    };
    let ticked: () => void = () => undefined;
    await start([fakePart('good', [], { tick: async () => void (ticks++, ticked()) }), fakePart('bad', [], { handOver: boom })]);
    expect(await post('/shutdown', { handover: true })).toBe(409);
    const next = new Promise<void>((resolve) => (ticked = resolve));
    await next;
    expect(ticks).toBeGreaterThan(0);
    expect(await post('/shutdown')).toBe(200);
    expect(await gone).toBe(0);
    host = null;
  });

  it('a part whose answers throw keeps the service and the others running', async () => {
    let bad = false;
    const answer = <T>(value: T) => (): T => {
      if (bad) {
        throw new Error('boom');
      }
      return value;
    };
    let ticked: () => void = () => undefined;
    const rows = answer({ bad: { state: 'running' as const, detail: null } });
    await start([fakePart('good', [], { tick: async () => ticked() }), fakePart('bad', [], { components: rows, keepsAlive: answer(null), dreyClients: answer(0) })], { idleMs: 1 });
    bad = true;
    for (let i = 0; i < 3; i++) {
      await new Promise<void>((resolve) => (ticked = resolve));
    }
    expect((await readServiceLock(home))?.components).toMatchObject({ good: { state: 'running' }, bad: { state: 'failed', detail: 'boom' } });
  });

  it('a part that hangs in ready, in its look and in stop does not keep the service from starting, leaving and ending', async () => {
    const never = (): Promise<never> => new Promise(() => undefined);
    const calls: string[] = [];
    await start([fakePart('good', calls), fakePart('bad', [], { ready: never, tick: never, stop: never })], { idleMs: 60, partLimits: limitsOf(20) });
    expect(await gone).toBe(0);
    expect(calls).toEqual(['good:start', 'good:ready', 'good:end', 'good:stop']);
    expect(await readServiceLock(home)).toBeNull();
    host = null;
  });

  it('counts the Dreys itself: one that is here keeps the service whatever the parts say, and it leaves after the last', async () => {
    settings = {};
    let ticks = 0;
    const started = await start([fakePart('notes', [], { tick: async () => void ticks++ })], { withDreyGraceMs: 30 });
    const drey = new DreyPresence();
    drey.be((await readServiceLock(home))!);
    await vi.waitFor(() => expect(started.status().dreyClients).toBe(1));
    const seen = ticks;
    await vi.waitFor(() => expect(ticks).toBeGreaterThan(seen + 1));
    expect(started.status().sleep).toEqual({ sleep: false, reason: 'drey' });
    drey.leave();
    await drey.idle();
    expect(await gone).toBe(0);
    host = null;
  });

  it('the answer to an action and to a changed preference comes after the lock and the part know it', async () => {
    let state: 'stopped' | 'running' = 'stopped';
    const told: unknown[] = [];
    const part = fakePart('agents', [], {
      components: () => ({ agents: { state, detail: null } }),
      control: async () => ((state = 'running'), { ok: true }),
      preferencesChanged: async () => void told.push(settings['service.load.heavySeats']),
    });
    await start([part], { tickMs: 60_000 });
    expect(await post('/components/agents/start')).toBe(200);
    expect((await readServiceLock(home))?.components['agents']?.state).toBe('running');
    expect(await post('/settings', { heavySeats: 3 })).toBe(200);
    expect(told).toEqual([3]);
  });

  it('any preference is changed over the control port, checked and applied at once', async () => {
    await start([]);
    expect(await post('/settings', { enabled: false, idleMinutes: 30, logLevel: 'loud', secret: 1 })).toBe(200);
    expect(settings).toMatchObject({ 'service.enabled': false, 'service.autostart': false, 'service.idleMinutes': 30 });
    expect(settings).not.toHaveProperty('service.logLevel');
    expect((await readServiceLock(home))?.mode).toBe('with-drey');
  });

  it('says when Windows does not take the start with it, and tries again with the next change, not every few seconds', async () => {
    const applyAutostart = vi.fn(async (on: boolean) => (on ? undefined : Promise.reject(new Error('access denied'))));
    settings = { 'service.enabled': true, 'service.autostart': true };
    await start([], { applyAutostart });
    const lock = (await readServiceLock(home))!;
    const off = async (): Promise<unknown> => {
      const reply = await fetch(`http://127.0.0.1:${lock.port}/settings`, { method: 'POST', headers: { Authorization: `Bearer ${lock.token}` }, body: JSON.stringify({ autostart: false }) });
      return reply.json();
    };
    expect(await off()).toMatchObject({ ok: true, autostart: true, error: expect.stringContaining('access denied') });
    await host!.look();
    expect(applyAutostart.mock.calls).toEqual([[true], [false]]);
    applyAutostart.mockResolvedValue(undefined);
    expect(await off()).toEqual({ ok: true, mode: 'background', autostart: false });
  });

  it('one part ends, its work first, and the service goes on without it, also at its next start and at sign-in', async () => {
    const calls: string[] = [];
    const ended: string[] = [];
    const applyAutostart = vi.fn(async () => void calls.push(`autostart without ${ended.join()}`));
    settings = { 'service.enabled': true, 'service.autostart': true };
    const service = await start([fakePart('notes', calls), fakePart('agents', calls, { keepsAlive: () => ({ reason: 'work' }) })], { applyAutostart, partFiles: { agents: 'C:/plugins/tickets/part.js' }, partEnded: (id) => ended.push(id), tickMs: 60_000 });
    expect(service.status().parts).toEqual([{ id: 'notes', entry: null, holds: null }, { id: 'agents', entry: 'C:/plugins/tickets/part.js', holds: 'work' }]);
    calls.length = 0;
    expect(await post('/parts/agents/end')).toBe(200);
    expect(calls).toEqual(['agents:end', 'agents:stop', 'autostart without agents']);
    expect(await readServiceLock(home)).toMatchObject({ parts: ['notes'], components: { notes: { state: 'running' } } });
    expect(service.status().sleep).toEqual({ sleep: true });
    expect([await post('/parts/agents/end'), await post('/parts/notes/end')]).toEqual([404, 409]);
  });

  it('a shutdown lets a part that is just ending finish its work', async () => {
    const calls: string[] = [];
    let finish: () => void = () => undefined;
    const work = new Promise<void>((resolve) => (finish = resolve));
    const service = await start([fakePart('notes', calls), fakePart('agents', calls, { endWork: () => work.then(() => void calls.push('agents:end')) })]);
    calls.length = 0;
    const ending = service.endPart('agents');
    const leaving = service.shutdown({ handover: false });
    finish();
    await Promise.all([ending, leaving]);
    expect(calls).toEqual(['agents:end', 'agents:stop', 'notes:end', 'notes:stop']);
    host = null;
  });

  it('a refused handover is a 409 and the service serves on', async () => {
    const busy: Partial<RunningServicePart> = { canHandOver: async () => ({ ok: false, error: 'busy' }) };
    await start([fakePart('agents', [], busy)]);
    expect(await post('/shutdown', { handover: true })).toBe(409);
    expect(await post('/components/agents/stop')).toBe(409);
    expect(await readServiceLock(home)).not.toBeNull();
  });
});
