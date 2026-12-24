import { mkdtempSync, rmSync } from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClaimProbe } from '../../packages/drey-service/src/boot-claim';
import { removeServiceLock, writeServiceLock, type ServiceLock } from '../../packages/drey-service/src/service-lock';
import { ServiceHome } from './service-home';
import { REVIVAL_LIMIT, REVIVAL_WINDOW_MS, ServiceLooks, ServiceRevival, type ServiceLook } from './service-revival';

const PID = 4242;
const STARTED = Date.parse('2026-12-22T10:00:00.000Z');
const gone = { alive: () => false, startMs: async () => null };
const bornAt = (ms: number | null) => ({ alive: () => true, startMs: async () => ms });
const there = bornAt(STARTED - 1_000);

describe('ServiceLooks', () => {
  let home: string;
  beforeEach(() => {
    home = mkdtempSync(path.join(tmpdir(), 'drey-revival-'));
  });
  afterEach(() => rmSync(home, { recursive: true, force: true }));

  const looks = (probe: ClaimProbe, answers = true): ServiceLooks => new ServiceLooks(new ServiceHome(home, () => undefined), async () => answers, () => probe);
  const lockAt = (port: number): ServiceLock => {
    const off = { state: 'stopped', detail: null } as const;
    return { version: 1, pid: PID, build: 'b', startedAt: '2026-12-22T10:00:00.000Z', home, vaultPath: 'C:/work', port, token: 't', components: { engine: { state: 'running', detail: null, port }, runner: off, gateway: off, mcp: off } };
  };

  it('a lock whose process is gone is a crash; one that removed its lock left in order', async () => {
    await writeServiceLock(home, lockAt(1));
    expect(await looks(gone).look()).toBe('crashed');
    expect(await looks(there).look()).toBe('busy');
    await removeServiceLock(home, PID);
    expect(await looks(gone).look()).toBe('left');
  });

  it('a crashed service whose number another program has now is a crash; a birth that cannot be read is no proof', async () => {
    await writeServiceLock(home, lockAt(1));
    expect(await looks(bornAt(STARTED + 3_600_000)).look()).toBe('crashed');
    expect(await looks(bornAt(null)).look()).toBe('busy');
  });

  it('a running service is not taken for crashed because the clock was set (Linux): its mark decides', async () => {
    const mark = { pid: PID, boot: 'b1', ticks: 987 };
    const late = (ticks: number): ClaimProbe => ({ ...bornAt(STARTED + 3_600_000), mark: async () => ({ ...mark, ticks }) });
    await writeServiceLock(home, { ...lockAt(1), mark });
    expect(await looks(late(987)).look()).toBe('busy');
    expect(await looks(late(5)).look()).toBe('crashed');
    await writeServiceLock(home, lockAt(1)); // an older build's
    expect(await looks(late(987)).look()).toBe('crashed');
  });

  it('asks when the process was born once per lock, not at every look', async () => {
    const startMs = vi.fn(async () => STARTED - 1_000);
    const looking = looks({ alive: () => true, startMs });
    await writeServiceLock(home, lockAt(1));
    expect(await looking.look()).toBe('busy');
    expect(await looking.look()).toBe('busy');
    expect(startMs).toHaveBeenCalledTimes(1);
    await writeServiceLock(home, { ...lockAt(1), startedAt: '2026-12-22T11:00:00.000Z' });
    expect(await looking.look()).toBe('busy');
    expect(startMs).toHaveBeenCalledTimes(2);
  });

  it('a service that answers is live, whatever its number says; one whose parts do not is busy', async () => {
    const server = http.createServer((_req, res) => void res.end('{}'));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      await writeServiceLock(home, lockAt((server.address() as AddressInfo).port));
      expect(await looks(gone).look()).toBe('live');
      expect(await looks(gone, false).look()).toBe('busy');
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
});

function rig(looks: () => ServiceLook, start: () => Promise<void> = () => Promise.resolve()) {
  const clock = { now: 1_000_000 };
  const calls = { start: vi.fn(start), follow: vi.fn(() => Promise.resolve()), left: vi.fn(), gaveUp: vi.fn(), starting: false };
  const revival = new ServiceRevival({
    look: () => Promise.resolve(looks()),
    follow: calls.follow,
    start: calls.start,
    starting: () => calls.starting,
    left: calls.left,
    gaveUp: calls.gaveUp,
    log: () => undefined,
    now: () => clock.now,
  });
  const lost = async (): Promise<void> => {
    revival.lost();
    await revival.idle();
  };
  return { revival, calls, clock, lost };
}

describe('ServiceRevival', () => {
  it('starts a crashed service again', async () => {
    const { calls, lost } = rig(() => 'crashed');
    await lost();
    expect(calls.start).toHaveBeenCalledTimes(1);
    expect(calls.gaveUp).not.toHaveBeenCalled();
  });

  it('starts nothing for a service that was stopped or handed over, nor beside one that is still there', async () => {
    for (const look of ['left', 'busy', 'live'] as const) {
      const { calls, lost } = rig(() => look);
      await lost();
      expect(calls.start).not.toHaveBeenCalled();
      expect(calls.follow).toHaveBeenCalledTimes(look === 'live' ? 1 : 0);
      expect(calls.left).toHaveBeenCalledTimes(look === 'left' ? 1 : 0);
    }
  });

  it('starts nothing after the owner stopped it, even when the service broke off on its way out', async () => {
    const { revival, calls, lost } = rig(() => 'crashed');
    revival.rest();
    await lost();
    expect(calls.start).not.toHaveBeenCalled();
    revival.resume();
    await lost();
    expect(calls.start).toHaveBeenCalledTimes(1);
  });

  it('gives up on one that crashes at once, says so one time, and begins again with the next start of the owner', async () => {
    const { revival, calls, lost } = rig(() => 'crashed');
    for (let round = 0; round < REVIVAL_LIMIT + 3; round += 1) {
      await lost();
    }
    expect(calls.start).toHaveBeenCalledTimes(REVIVAL_LIMIT);
    expect(calls.gaveUp).toHaveBeenCalledTimes(1);
    expect(calls.gaveUp).toHaveBeenCalledWith(null);
    revival.resume();
    await lost();
    expect(calls.start).toHaveBeenCalledTimes(REVIVAL_LIMIT + 1);
  });

  it('following a service another Drey brought back does not begin the count again', async () => {
    let look: ServiceLook = 'crashed';
    const { revival, calls, lost } = rig(() => look);
    for (let round = 0; round < REVIVAL_LIMIT + 2; round += 1) {
      look = 'crashed';
      await lost();
      look = 'live';
      await lost();
      revival.followed();
    }
    expect(calls.start).toHaveBeenCalledTimes(REVIVAL_LIMIT);
  });

  it('crashes far apart never add up to the limit', async () => {
    const { calls, clock, lost } = rig(() => 'crashed');
    for (let round = 0; round < REVIVAL_LIMIT * 2; round += 1) {
      await lost();
      clock.now += REVIVAL_WINDOW_MS;
    }
    expect(calls.start).toHaveBeenCalledTimes(REVIVAL_LIMIT * 2);
    expect(calls.gaveUp).not.toHaveBeenCalled();
  });

  it('a start that fails ends it with the reason', async () => {
    const { calls, lost } = rig(() => 'crashed', () => Promise.reject(new Error('spawn refused')));
    await lost();
    await lost();
    expect(calls.start).toHaveBeenCalledTimes(1);
    expect(calls.gaveUp).toHaveBeenCalledWith('spawn refused');
  });

  it('one look at a time, and none while a start is under way', async () => {
    const { revival, calls, lost } = rig(() => 'crashed');
    revival.lost();
    revival.lost();
    await revival.idle();
    expect(calls.start).toHaveBeenCalledTimes(1);
    calls.starting = true;
    await lost();
    expect(calls.start).toHaveBeenCalledTimes(1);
  });
});
