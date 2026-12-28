import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppSweepPorts } from './leftover-plan';
import type { ProcessInfo, RecordedShell } from './leftover-shells';
import { BOOT_TOLERANCE_MS, machineIdentity, parseRecordName, RECORD_MAX_AGE_MS, RECORD_MAX_BYTES, sweepEarlierDreys } from './start-sweep';

const T = 1_800_000_000_000;
const BOOT = T - 86_400_000;
const MACHINE = 'WORKSTATION';
const OWN = 10;
const DEAD_OWNER = 20;
const LIVE_OWNER = 30;

function ports(live: Set<number>, children: ProcessInfo[]): AppSweepPorts & { ended: number[]; queries: number } {
  const out = {
    ended: [] as number[],
    queries: 0,
    alive: (pid: number) => live.has(pid),
    childrenOf: async (parents: readonly number[]) => {
      out.queries++;
      return children.filter((c) => parents.includes(c.parentPid) && live.has(c.pid));
    },
    end: async ({ pid }: ProcessInfo) => {
      out.ended.push(pid);
      live.delete(pid);
      return true;
    },
  };
  return out;
}

const line = (s: RecordedShell): string => `${JSON.stringify(s)}\n`;
const shellOf = (pid: number, hostPid: number, over: Partial<RecordedShell> = {}): RecordedShell => ({
  pid,
  hostPid,
  file: 'powershell.exe',
  startedAt: T,
  requestedAt: T - 300,
  hostStartedAt: T - 10_000,
  boot: BOOT,
  machine: MACHINE,
  ...over,
});
const procOf = (pid: number, parentPid: number, name = 'powershell.exe'): ProcessInfo => ({ pid, parentPid, name, createdAt: T - 200 });

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terminal-start-sweep-'));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const write = (name: string, text: string): void => fs.writeFileSync(path.join(dir, name), text);
const exists = (name: string): boolean => fs.existsSync(path.join(dir, name));

async function sweep(p: AppSweepPorts, over: { platform?: NodeJS.Platform; now?: number; boot?: number; machine?: string } = {}) {
  const logs: string[] = [];
  const result = await sweepEarlierDreys({
    dir,
    ownPid: OWN,
    platform: over.platform ?? 'win32',
    ports: p,
    boot: over.boot ?? BOOT,
    machine: over.machine ?? MACHINE,
    now: () => over.now ?? Date.now(),
    log: (l) => logs.push(l),
  });
  return { result, logs };
}

const EMPTY = { ended: [], skipped: [], kept: [], removed: [] };

describe('the start sweep (D-334)', () => {
  it('names: only `<pid>-<id>.jsonl|tmp` is a record', () => {
    expect(parseRecordName('123-0a1b-c2.jsonl')).toEqual({ ownerPid: 123, temporary: false });
    expect(parseRecordName('123-0a1b.tmp')).toEqual({ ownerPid: 123, temporary: true });
    expect(parseRecordName('config.json')).toBeNull();
    expect(parseRecordName('0-x.jsonl')).toBeNull();
  });

  it('the identity: boot time from the uptime, the host name', () => {
    expect(machineIdentity(T, 3_600, 'PC')).toEqual({ boot: T - 3_600_000, machine: 'PC' });
  });

  it('two Dreys side by side: a live Drey\'s record is never read, its own is never read, a dead one\'s is swept', async () => {
    write(`${OWN}-own.jsonl`, line(shellOf(101, 51)));
    write(`${LIVE_OWNER}-live.jsonl`, line(shellOf(102, 52)));
    write(`${DEAD_OWNER}-dead.jsonl`, line(shellOf(103, 53)));
    // Every host is gone and every shell runs: only the owner tells the records apart.
    const p = ports(new Set([OWN, LIVE_OWNER, 101, 102, 103]), [procOf(101, 51), procOf(102, 52), procOf(103, 53)]);
    const { result, logs } = await sweep(p);
    expect(p.ended).toEqual([103]);
    expect(p.queries).toBe(1);
    expect(result.removed).toEqual([`${DEAD_OWNER}-dead.jsonl`]);
    expect(exists(`${OWN}-own.jsonl`) && exists(`${LIVE_OWNER}-live.jsonl`)).toBe(true);
    expect(logs).toEqual([expect.stringContaining('shell powershell.exe 103')]);
  });

  it('a shell with a program started from it: left running, one log line naming it, the record kept', async () => {
    write(`${DEAD_OWNER}-dead.jsonl`, line(shellOf(103, 53)));
    const p = ports(new Set([103, 300]), [procOf(103, 53), { pid: 300, parentPid: 103, name: 'node.exe', createdAt: T + 1_000 }]);
    const { result, logs } = await sweep(p);
    expect(p.ended).toEqual([]);
    expect(logs).toEqual([expect.stringMatching(/left the shell powershell\.exe 103 \(node\.exe\)/)]);
    expect(result.removed).toEqual([]);
    expect(exists(`${DEAD_OWNER}-dead.jsonl`)).toBe(true);
  });

  it('a record from another boot or another machine is removed without ending anything', async () => {
    write(`${DEAD_OWNER}-a.jsonl`, line(shellOf(103, 53, { boot: BOOT - 3_600_000 })));
    write(`${DEAD_OWNER}-b.jsonl`, line(shellOf(104, 54, { machine: 'LAPTOP' })));
    write(`${DEAD_OWNER}-c.jsonl`, line(shellOf(105, 55, { boot: undefined })));
    const p = ports(new Set([103, 104, 105]), [procOf(103, 53), procOf(104, 54), procOf(105, 55)]);
    const { result } = await sweep(p);
    expect(p.ended).toEqual([]);
    expect(p.queries).toBe(0);
    expect(result.removed.sort()).toEqual([`${DEAD_OWNER}-a.jsonl`, `${DEAD_OWNER}-b.jsonl`, `${DEAD_OWNER}-c.jsonl`]);
  });

  it('a boot time read a little differently in the same boot still counts as this boot', async () => {
    write(`${DEAD_OWNER}-dead.jsonl`, line(shellOf(103, 53, { boot: BOOT + BOOT_TOLERANCE_MS - 1 })));
    const p = ports(new Set([103]), [procOf(103, 53)]);
    await sweep(p);
    expect(p.ended).toEqual([103]);
  });

  it('a dead owner whose host still runs: nothing ended, the record kept for a later start', async () => {
    write(`${DEAD_OWNER}-dead.jsonl`, line(shellOf(103, 53)));
    const p = ports(new Set([53, 103]), [procOf(103, 53)]);
    const { result } = await sweep(p);
    expect(p.ended).toEqual([]);
    expect(result.removed).toEqual([]);
  });

  it('a recorded pid reused by an unrelated process: never ended; the record goes once it is a week old', async () => {
    write(`${DEAD_OWNER}-dead.jsonl`, line(shellOf(103, 53)));
    const later: ProcessInfo = { ...procOf(103, 53), createdAt: T + 3_600_000 };
    expect((await sweep(ports(new Set([103]), [later]))).result.removed).toEqual([]);
    const p = ports(new Set([103]), [later]);
    const { result } = await sweep(p, { now: Date.now() + RECORD_MAX_AGE_MS + 60_000 });
    expect(p.ended).toEqual([]);
    expect(result.removed).toEqual([`${DEAD_OWNER}-dead.jsonl`]);
  });

  it('a corrupt, oversized or half-written record is ignored and removed, never a crash', async () => {
    write(`${DEAD_OWNER}-a.jsonl`, '\u0000\u0000{"pid":12');
    write(`${DEAD_OWNER}-b.jsonl`, 'x'.repeat(RECORD_MAX_BYTES + 1));
    write(`${DEAD_OWNER}-c.tmp`, '{"pid":');
    write(`${LIVE_OWNER}-d.tmp`, '{"pid":');
    write('notes.txt', 'not a record');
    const p = ports(new Set([LIVE_OWNER]), []);
    const { result } = await sweep(p);
    expect(result.removed.sort()).toEqual([`${DEAD_OWNER}-a.jsonl`, `${DEAD_OWNER}-b.jsonl`, `${DEAD_OWNER}-c.tmp`]);
    expect(exists(`${LIVE_OWNER}-d.tmp`) && exists('notes.txt')).toBe(true);
    expect(p.ended).toEqual([]);
  });

  it('a missing folder is no error, and outside Windows nothing is read or ended', async () => {
    write(`${DEAD_OWNER}-dead.jsonl`, line(shellOf(103, 53)));
    const p = ports(new Set([103]), [procOf(103, 53)]);
    expect((await sweep(p, { platform: 'linux' })).result).toEqual(EMPTY);
    expect(p.queries).toBe(0);
    fs.rmSync(dir, { recursive: true, force: true });
    expect((await sweep(p)).result).toEqual(EMPTY);
  });
});
