import { describe, expect, it } from 'vitest';
import { planHost, sweepRecordedShells, type AppSweepPorts } from './leftover-plan';
import type { ProcessInfo, RecordedShell } from './leftover-shells';

const T = 1_800_000_000_000;
const HOST = 50;
const shellAt = (pid: number, at: number): RecordedShell => ({ pid, hostPid: HOST, file: 'powershell.exe', startedAt: at, requestedAt: at - 300, hostStartedAt: T - 60_000 });
const shell = shellAt(100, T);
const proc = (pid: number, parentPid: number, name: string, createdAt: number): ProcessInfo => ({ pid, parentPid, name, createdAt });
const shellProc = proc(100, HOST, 'powershell.exe', T - 200);
const hostConhost = proc(101, HOST, 'conhost.exe', T - 250);

const ends = (plan: ReturnType<typeof planHost>): number[] => plan.end.map((e) => e.proc.pid);

describe('the start sweep\'s plan for one dead host (D-334)', () => {
  it('a leftover shell without children: the shell, then its console host, each by exact pid', () => {
    const plan = planHost([shell], HOST, false, [shellProc, hostConhost]);
    expect(plan.end).toEqual([
      { proc: shellProc, what: 'shell' },
      { proc: hostConhost, what: 'console host' },
    ]);
    expect(plan.kept).toEqual([]);
  });

  it('a leftover shell the owner started something from: left running with its console host, the children named', () => {
    const server = proc(300, 100, 'node.exe', T + 60_000);
    const editor = proc(301, 100, 'notepad.exe', T + 90_000);
    const plan = planHost([shell], HOST, false, [shellProc, hostConhost, server, editor]);
    expect(plan.end).toEqual([]);
    expect(plan.kept).toEqual([{ shell: shellProc, children: [server, editor] }]);
    expect(plan.skipped).toEqual([expect.stringContaining('console host of a shell left running')]);
  });

  it('a shell whose only child is a console host: both ended', () => {
    const own = proc(102, 100, 'conhost.exe', T + 10);
    expect(ends(planHost([shell], HOST, false, [shellProc, own]))).toEqual([100, 102]);
  });

  it('a process naming the shell\'s pid as parent but older than the shell is no child of it, and never ended', () => {
    const stale = proc(400, 100, 'sqlservr.exe', T - 86_400_000);
    const plan = planHost([shell], HOST, false, [shellProc, stale]);
    expect(ends(plan)).toEqual([100]);
    expect(plan.kept).toEqual([]);
  });

  it('a live host: nothing at all', () => {
    const plan = planHost([shell], HOST, true, [shellProc, hostConhost]);
    expect(plan.end).toEqual([]);
    expect(plan.skipped).toEqual([expect.stringContaining('still runs')]);
  });

  it('a console host outside every recorded window, or another program under the host: never', () => {
    const stranger = proc(103, HOST, 'conhost.exe', T - 30_000);
    const other = proc(104, HOST, 'Code.exe', T - 100);
    const plan = planHost([shell], HOST, false, [stranger, other]);
    expect(plan.end).toEqual([]);
    expect(plan.skipped).toHaveLength(2);
  });

  it('the console host of a shell already gone is ended', () => {
    expect(ends(planHost([shell], HOST, false, [hostConhost]))).toEqual([101]);
  });

  it('a console host in the windows of two shells, one of them left running: it stays', () => {
    const second = shellAt(200, T + 100);
    const secondProc = proc(200, HOST, 'powershell.exe', T - 100);
    const child = proc(500, 200, 'node.exe', T + 5_000);
    const shared = proc(105, HOST, 'conhost.exe', T - 150);
    const plan = planHost([shell, second], HOST, false, [shellProc, secondProc, child, shared]);
    expect(ends(plan)).toEqual([100]);
    expect(plan.kept.map((k) => k.shell.pid)).toEqual([200]);
  });

  it('a line without request or host start time matches nothing', () => {
    const old: RecordedShell = { pid: 100, hostPid: HOST, file: 'powershell.exe', startedAt: T };
    expect(planHost([old], HOST, false, [shellProc, hostConhost]).end).toEqual([]);
  });
});

function ports(live: Set<number>, procs: ProcessInfo[], endOk = true): AppSweepPorts & { ended: number[]; asked: number[][] } {
  const out = {
    ended: [] as number[],
    asked: [] as number[][],
    alive: (pid: number) => live.has(pid),
    childrenOf: async (parents: readonly number[]) => {
      out.asked.push([...parents]);
      return procs.filter((p) => parents.includes(p.parentPid) && live.has(p.pid));
    },
    end: async ({ pid }: ProcessInfo) => {
      out.ended.push(pid);
      if (endOk) {
        live.delete(pid);
      }
      return endOk;
    },
  };
  return out;
}

describe('sweepRecordedShells', () => {
  it('asks for the children of the host and of its live shells, and ends exact pids in the plan\'s order', async () => {
    const p = ports(new Set([100, 101]), [shellProc, hostConhost]);
    const result = await sweepRecordedShells([shell], p);
    expect(p.asked).toEqual([[HOST, 100]]);
    expect(p.ended).toEqual([100, 101]);
    expect(result.ended).toEqual(['shell powershell.exe 100', 'console host conhost.exe 101']);
  });

  it('names a shell left running with the programs under it', async () => {
    const p = ports(new Set([100, 300]), [shellProc, proc(300, 100, 'node.exe', T + 1_000)]);
    const result = await sweepRecordedShells([shell], p);
    expect(p.ended).toEqual([]);
    expect(result.kept).toEqual(['powershell.exe 100 (node.exe)']);
  });

  it('a live host costs no query', async () => {
    const p = ports(new Set([HOST, 100]), [shellProc]);
    expect((await sweepRecordedShells([shell], p)).skipped).toEqual([expect.stringContaining('still runs')]);
    expect(p.asked).toEqual([]);
  });

  it('reports an end that failed', async () => {
    const p = ports(new Set([100]), [shellProc], false);
    expect((await sweepRecordedShells([shell], p)).skipped).toEqual([expect.stringContaining('could not be ended')]);
  });
});
