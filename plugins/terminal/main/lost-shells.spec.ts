import { describe, expect, it } from 'vitest';
import type { ProcessInfo, RecordedShell } from './leftover-shells';
import { LostShells, withDescendants, type LostShellPorts } from './lost-shells';
import type { SpawnedShell } from './host-connection';

const T = 1_700_000_000_000;
const HOST = 50;

const spawned = (pid: number, hostPid = HOST): SpawnedShell => ({ sessionId: `s${pid}`, pid, hostPid, file: 'C:\\Windows\\cmd.exe', requestedAt: T, hostStartedAt: T - 500 });
const recorded = (pid: number, hostPid = HOST): RecordedShell => ({ pid, hostPid, file: 'C:\\Windows\\cmd.exe', startedAt: T + 100, requestedAt: T, hostStartedAt: T - 500 });
const proc = (pid: number, over: Partial<ProcessInfo> = {}): ProcessInfo => ({ pid, parentPid: HOST, name: 'cmd.exe', createdAt: T + 50, ...over });

/** A machine with a clock: a listing and an end take the time they are told to. */
function machine(running: readonly ProcessInfo[], takes = { list: 0, end: 0 }): { ports: LostShellPorts; ended: number[]; waits: number[]; now: () => number } {
  const ended: number[] = [];
  const waits: number[] = [];
  let clock = 0;
  const spend = (ms: number, timeout: number): boolean => {
    waits.push(timeout);
    clock += Math.min(ms, timeout);
    return ms <= timeout;
  };
  return {
    ended,
    waits,
    now: () => clock,
    ports: {
      alive: (pid) => running.some((entry) => entry.pid === pid) && !ended.includes(pid),
      below: (_parents, timeout) => (spend(takes.list, timeout) ? running : []),
      end: (procs, timeout) => void (spend(takes.end, timeout) && ended.push(...procs.map(({ pid }) => pid))),
    },
  };
}

function lostOn(system: ReturnType<typeof machine>, ...shells: SpawnedShell[]): LostShells {
  const lost = new LostShells({ platform: 'win32', endTreeNow: () => undefined, ports: system.ports, now: system.now });
  lost.lost(shells);
  return lost;
}

describe('LostShells', () => {
  it('on Windows ends the shells of a crashed host and what was started in them when Drey quits, not at the crash', () => {
    const system = machine([proc(100), proc(200, { parentPid: 100, name: 'node.exe', createdAt: T + 900 }), proc(300, { parentPid: 200, name: 'node.exe', createdAt: T + 950 })]);
    const shells = lostOn(system, spawned(100));
    expect(system.ended).toEqual([]);
    shells.endAll([recorded(100)], 5_000);
    expect(system.ended).toEqual([100, 200, 300]);
  });

  it('leaves a process alone that took the pid of a lost shell, or only names one as its parent', () => {
    const system = machine([proc(100, { createdAt: T + 60_000 }), proc(101, { parentPid: 7 }), proc(102), proc(400, { parentPid: 102, createdAt: T - 9_000 })]);
    lostOn(system, spawned(100), spawned(101), spawned(102)).endAll([recorded(100), recorded(101), recorded(102)], 5_000);
    expect(system.ended).toEqual([102]);
  });

  it('asks the system nothing without a crash', () => {
    const system = machine([proc(100)]);
    lostOn(system).endAll([recorded(100)], 5_000);
    expect(system.waits).toEqual([]);
  });

  it('waits once for all hosts together, never past the deadline', () => {
    const running = [proc(100), proc(101, { parentPid: 51 }), proc(102, { parentPid: 52 })];
    const shells = [spawned(100), spawned(101, 51), spawned(102, 52)];
    const records = [recorded(100), recorded(101, 51), recorded(102, 52)];
    const quick = machine(running, { list: 2_000, end: 500 });
    lostOn(quick, ...shells).endAll(records, 5_000);
    expect(quick.ended).toEqual([100, 101, 102]);
    expect(quick.waits).toEqual([5_000, 3_000]);

    const slow = machine(running, { list: 60_000, end: 60_000 });
    lostOn(slow, ...shells).endAll(records, 5_000);
    expect(slow.now()).toBe(5_000);
    expect(slow.ended).toEqual([]);
  });

  it('does nothing once the time is used up', () => {
    const system = machine([proc(100)]);
    lostOn(system, spawned(100)).endAll([recorded(100)], 0);
    expect(system.waits).toEqual([]);
  });

  it.each(['darwin', 'linux'] as const)('on %s ends the process groups at the crash, where no later proof exists', (platform) => {
    const ended: number[] = [];
    new LostShells({ platform, endTreeNow: (pid) => ended.push(pid), ports: machine([]).ports }).lost([spawned(100), spawned(101)]);
    expect(ended).toEqual([100, 101]);
  });
});

describe('withDescendants', () => {
  it('follows children of children once, also when two processes name each other', () => {
    const a = proc(1, { parentPid: 2 });
    const b = proc(2, { parentPid: 1 });
    expect(withDescendants([a], [a, b]).map((entry) => entry.pid)).toEqual([1, 2]);
  });
});
