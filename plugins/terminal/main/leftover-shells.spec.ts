import { describe, expect, it } from 'vitest';
import { APP_RULES, classifyLeftover, creationWindow, endRecordedShells, parseRecord, SUITE_RULES, type ProcessInfo, type RecordedShell, type ShellSweepPorts } from './leftover-shells';

const T = 1_800_000_000_000;
/** Host forked at T-10 s, spawn asked at T-300 ms, answered at T. */
const shell: RecordedShell = {
  pid: 100,
  hostPid: 50,
  file: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
  startedAt: T,
  requestedAt: T - 300,
  hostStartedAt: T - 10_000,
};
const proc = (over: Partial<ProcessInfo>): ProcessInfo => ({ pid: 100, parentPid: 50, name: 'powershell.exe', createdAt: T - 200, ...over });

describe('the leftover decision under both rule sets (D-335, D-334)', () => {
  for (const rules of [SUITE_RULES, APP_RULES]) {
    const name = rules.strict ? 'app' : 'suite';

    it(`${name}: live host - never, whatever the process`, () => {
      expect(classifyLeftover(shell, proc({}), true, rules)).toMatchObject({ kind: 'foreign', reason: expect.stringContaining('still runs') });
      expect(classifyLeftover(shell, proc({ pid: 101, name: 'conhost.exe' }), true, rules).kind).toBe('foreign');
    });

    it(`${name}: dead host and a child created between request and answer - the shell and a console host are ours`, () => {
      expect(classifyLeftover(shell, proc({}), false, rules)).toEqual({ kind: 'ours', what: 'shell' });
      expect(classifyLeftover(shell, proc({ pid: 101, name: 'conhost.exe', createdAt: T - 250 }), false, rules)).toEqual({ kind: 'ours', what: 'console host' });
    });

    it(`${name}: a pid reused by an unrelated later process, or under another parent - never`, () => {
      expect(classifyLeftover(shell, proc({ createdAt: T + 3_600_000 }), false, rules)).toMatchObject({ kind: 'foreign', reason: expect.stringContaining('reused') });
      expect(classifyLeftover(shell, proc({ createdAt: T - 3_600_000 }), false, rules).kind).toBe('foreign');
      expect(classifyLeftover(shell, proc({ parentPid: 7 }), false, rules).kind).toBe('foreign');
    });

    it(`${name}: program mismatch - never`, () => {
      expect(classifyLeftover(shell, proc({ name: 'node.exe' }), false, rules).kind).toBe('foreign');
      expect(classifyLeftover(shell, proc({ pid: 102, name: 'Code.exe' }), false, rules).kind).toBe('foreign');
      expect(classifyLeftover({ ...shell, file: 'pwsh' }, proc({ name: 'powershell.exe' }), false, rules).kind).toBe('foreign');
    });
  }

  it('app: the window runs from the request (and the host start) to the answer, a second either side', () => {
    expect(creationWindow(shell, APP_RULES)).toEqual({ from: T - 1_300, to: T + 1_000 });
    // a console host created 30 s before the request: the suite's minute takes it, the app does not
    const early = proc({ pid: 101, name: 'conhost.exe', createdAt: T - 30_000 });
    expect(classifyLeftover(shell, early, false, SUITE_RULES).kind).toBe('ours');
    expect(classifyLeftover(shell, early, false, APP_RULES).kind).toBe('foreign');
    // nothing created before the host itself, however close to the request
    const firstSpawn: RecordedShell = { ...shell, requestedAt: T - 5_000, hostStartedAt: T - 300 };
    expect(classifyLeftover(firstSpawn, proc({ createdAt: T - 4_000 }), false, APP_RULES).kind).toBe('foreign');
    expect(classifyLeftover(firstSpawn, proc({ createdAt: T - 200 }), false, APP_RULES).kind).toBe('ours');
  });

  it('app: a line without the request or host start time is never matched; the suite still matches it', () => {
    const old: RecordedShell = { pid: 100, hostPid: 50, file: 'powershell.exe', startedAt: T };
    expect(creationWindow(old, APP_RULES)).toBeNull();
    expect(classifyLeftover(old, proc({}), false, APP_RULES)).toMatchObject({ kind: 'foreign', reason: expect.stringContaining('no request') });
    expect(classifyLeftover(old, proc({}), false, SUITE_RULES).kind).toBe('ours');
  });

  it('a corrupt record is ignored line by line, a malformed optional field dropped, never thrown', () => {
    const app = { ...shell, boot: T - 86_400_000, machine: 'PC' };
    const text = `${JSON.stringify(app)}\n{"pid":"x"}\n{"pid":1,"hostPid":-2,"file":"a","startedAt":3}\nnot json\n\u0000\u0000\n${JSON.stringify({ pid: 5, hostPid: 6, file: 'a', startedAt: 7, requestedAt: 'x', machine: 9 })}\n{"pid":5,"hos`;
    expect(parseRecord(text)).toEqual([app, { pid: 5, hostPid: 6, file: 'a', startedAt: 7 }]);
    expect(parseRecord('')).toEqual([]);
    expect(parseRecord('[1,2,3]')).toEqual([]);
  });
});

function fakePorts(live: Set<number>, children: ProcessInfo[]): ShellSweepPorts & { ended: number[] } {
  const ended: number[] = [];
  return {
    ended,
    alive: (pid) => live.has(pid),
    childrenOf: (parents) => children.filter((c) => parents.includes(c.parentPid) && live.has(c.pid)),
    endTree: ({ pid }) => {
      ended.push(pid);
      live.delete(pid);
      return true;
    },
  };
}

describe('the e2e suite\'s sweep (unchanged since D-335)', () => {
  it('ends the shell and its console host with their trees, nothing else', () => {
    const ports = fakePorts(new Set([100, 101, 102]), [proc({}), proc({ pid: 101, name: 'conhost.exe' }), proc({ pid: 102, name: 'Code.exe' })]);
    const result = endRecordedShells([shell], ports);
    expect(ports.ended).toEqual([100, 101]);
    expect(result.skipped).toEqual([expect.stringContaining('Code.exe 102')]);
  });

  it('two launches side by side: the dead one\'s shell goes, the live one\'s stays', () => {
    const other: RecordedShell = { pid: 200, hostPid: 60, file: 'powershell.exe', startedAt: T };
    const ports = fakePorts(new Set([100, 60, 200]), [proc({}), proc({ pid: 200, parentPid: 60 })]);
    const result = endRecordedShells([shell, other], ports);
    expect(ports.ended).toEqual([100]);
    expect(result.skipped).toEqual([expect.stringContaining('still runs')]);
  });

  it('reports a process that could not be ended', () => {
    const ports = { ...fakePorts(new Set([100]), [proc({})]), endTree: () => false };
    expect(endRecordedShells([shell], ports).skipped).toEqual([expect.stringContaining('could not be ended')]);
  });
});
