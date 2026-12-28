import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { classifyLeftover, endRecordedShells, parseRecord, sweepLeftoverShells, type ProcessInfo, type RecordedShell, type ShellSweepPorts } from './shell-sweep';

const T = 1_800_000_000_000;
const shell: RecordedShell = { pid: 100, hostPid: 50, file: 'powershell.exe', startedAt: T };
const proc = (over: Partial<ProcessInfo>): ProcessInfo => ({ pid: 100, parentPid: 50, name: 'powershell.exe', createdAt: T - 500, ...over });

describe('classifyLeftover (D-335)', () => {
  it('owns the recorded shell and its console host once their host is gone', () => {
    expect(classifyLeftover(shell, proc({}), false)).toEqual({ kind: 'ours', what: 'shell' });
    expect(classifyLeftover(shell, proc({ pid: 101, name: 'conhost.exe', createdAt: T - 600 }), false)).toEqual({ kind: 'ours', what: 'console host' });
    expect(classifyLeftover({ ...shell, file: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\PowerShell' }, proc({}), false).kind).toBe('ours');
  });

  it('never touches a live launch, a stranger, or a reused pid', () => {
    expect(classifyLeftover(shell, proc({}), true)).toMatchObject({ kind: 'foreign', reason: expect.stringContaining('still runs') });
    // the owner's own PowerShell, whatever its parent
    expect(classifyLeftover(shell, proc({ parentPid: 7 }), false).kind).toBe('foreign');
    // the recorded pid, but a process created an hour later
    expect(classifyLeftover(shell, proc({ createdAt: T + 3_600_000 }), false)).toMatchObject({ kind: 'foreign', reason: expect.stringContaining('reused') });
    expect(classifyLeftover(shell, proc({ createdAt: T - 3_600_000 }), false).kind).toBe('foreign');
    // the recorded pid under another program's name
    expect(classifyLeftover(shell, proc({ name: 'node.exe' }), false).kind).toBe('foreign');
    // another child of the dead host that is no console host
    expect(classifyLeftover(shell, proc({ pid: 102, name: 'node.exe' }), false).kind).toBe('foreign');
  });
});

describe('parseRecord', () => {
  it('keeps well-formed lines and drops the rest', () => {
    const text = `${JSON.stringify(shell)}\n{"pid":"x"}\nnot json\n\r\n${JSON.stringify({ ...shell, pid: 5 })}\r\n`;
    expect(parseRecord(text).map((s) => s.pid)).toEqual([100, 5]);
  });
});

function fakePorts(live: Set<number>, children: ProcessInfo[]): ShellSweepPorts & { ended: number[]; queries: number } {
  const ports = {
    ended: [] as number[],
    queries: 0,
    alive: (pid: number) => live.has(pid),
    childrenOf: (parents: readonly number[]) => {
      ports.queries++;
      return children.filter((c) => parents.includes(c.parentPid) && live.has(c.pid));
    },
    endTree: ({ pid }: ProcessInfo) => {
      ports.ended.push(pid);
      live.delete(pid);
      return true;
    },
  };
  return ports;
}

describe('endRecordedShells', () => {
  it('ends the leftover shell and its console host, nothing else', () => {
    const ports = fakePorts(new Set([100, 101, 102]), [proc({}), proc({ pid: 101, name: 'conhost.exe' }), proc({ pid: 102, name: 'Code.exe' })]);
    const result = endRecordedShells([shell], ports);
    expect(ports.ended).toEqual([100, 101]);
    expect(result.ended).toEqual(['shell powershell.exe 100', 'console host conhost.exe 101']);
    expect(result.skipped).toEqual([expect.stringContaining('Code.exe 102')]);
  });

  it('asks for no process list when every recorded shell is gone', () => {
    const ports = fakePorts(new Set(), []);
    expect(endRecordedShells([shell], ports)).toEqual({ ended: [], skipped: [] });
    expect(ports.queries).toBe(0);
  });

  it('leaves the shells of a launch whose host still runs', () => {
    const ports = fakePorts(new Set([50, 100]), [proc({})]);
    const result = endRecordedShells([shell], ports);
    expect(ports.ended).toEqual([]);
    expect(result.skipped).toEqual([expect.stringContaining('still runs')]);
  });
});

describe('sweepLeftoverShells', () => {
  it('reads every record, removes the settled ones and keeps one with a skip', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shell-sweep-spec-'));
    try {
      fs.writeFileSync(path.join(dir, 'done.jsonl'), `${JSON.stringify(shell)}\n`);
      fs.writeFileSync(path.join(dir, 'live.jsonl'), `${JSON.stringify({ ...shell, pid: 200, hostPid: 60 })}\n`);
      fs.writeFileSync(path.join(dir, 'other.txt'), 'not a record');
      const ports = fakePorts(new Set([100, 60, 200]), [proc({}), proc({ pid: 200, parentPid: 60 })]);
      const lines: string[] = [];
      const result = sweepLeftoverShells((line) => lines.push(line), dir, ports);
      expect(ports.ended).toEqual([100]);
      expect(result.ended).toHaveLength(1);
      expect(fs.existsSync(path.join(dir, 'done.jsonl'))).toBe(false);
      expect(fs.existsSync(path.join(dir, 'live.jsonl'))).toBe(true);
      expect(fs.existsSync(path.join(dir, 'other.txt'))).toBe(true);
      expect(lines.some((l) => l.includes('ended 1 process'))).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('is silent on a folder that does not exist', () => {
    const lines: string[] = [];
    expect(sweepLeftoverShells((l) => lines.push(l), path.join(os.tmpdir(), `shell-sweep-missing-${process.pid}`), fakePorts(new Set(), []))).toEqual({ ended: [], skipped: [] });
    expect(lines).toEqual([]);
  });
});
