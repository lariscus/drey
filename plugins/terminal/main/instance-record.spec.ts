import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseRecord } from './leftover-shells';
import { InstanceShellRecord, MAX_SHELLS, recordFileName, type RecordFiles } from './instance-record';

const DIR = 'C:\\data\\plugins\\terminal\\shells';

class MemoryFiles implements RecordFiles {
  readonly files = new Map<string, string>();
  readonly writes: string[] = [];
  failing = false;
  mkdir(): void {}
  write(file: string, text: string): void {
    if (this.failing) {
      throw new Error('disk full');
    }
    this.writes.push(file);
    this.files.set(file, text);
  }
  rename(from: string, to: string): void {
    this.files.set(to, this.files.get(from) ?? '');
    this.files.delete(from);
  }
  remove(file: string): void {
    this.files.delete(file);
  }
}

function setup(over: { alive?: (pid: number) => boolean; ownerPid?: number; instanceId?: string } = {}) {
  const files = new MemoryFiles();
  const logs: string[] = [];
  const record = new InstanceShellRecord({ dir: DIR, ownerPid: over.ownerPid ?? 900, instanceId: over.instanceId ?? 'a1', boot: 77, machine: 'PC', files, now: () => 5, log: (m) => logs.push(m), alive: over.alive ?? (() => false) });
  return { record, files, logs };
}

const shell = (sessionId: string, pid: number) => ({ sessionId, pid, hostPid: 40, file: 'powershell.exe', requestedAt: 3, hostStartedAt: 2 });
const line = (pid: number) => ({ pid, hostPid: 40, file: 'powershell.exe', startedAt: 5, requestedAt: 3, hostStartedAt: 2, boot: 77, machine: 'PC' });

describe('InstanceShellRecord (D-334)', () => {
  it('lists the running shells in this instance\'s own file, written through a temporary file', () => {
    const { record, files } = setup();
    record.added(shell('s1', 11));
    record.added(shell('s2', 12));
    expect(record.file).toBe(path.join(DIR, '900-a1.jsonl'));
    expect(files.writes.every((f) => f.endsWith('.tmp'))).toBe(true);
    expect([...files.files.keys()]).toEqual([record.file]);
    // every line carries the spawn's window, this boot and this machine (D-334)
    expect(parseRecord(files.files.get(record.file)!)).toEqual([line(11), line(12)]);
  });

  it('drops a shell that exited and removes the file with the last one', () => {
    const { record, files } = setup();
    record.added(shell('s1', 11));
    record.added(shell('s2', 12));
    record.ended('s1');
    expect(parseRecord(files.files.get(record.file)!).map((s) => s.pid)).toEqual([12]);
    record.ended('s2');
    expect(files.files.size).toBe(0);
  });

  it('records no shell without a host pid or host start (it could never be proven) and keeps at most MAX_SHELLS', () => {
    const { record } = setup();
    record.added({ ...shell('x', 1), hostPid: undefined });
    record.added({ ...shell('y', 2), hostStartedAt: undefined });
    expect(record.list()).toEqual([]);
    for (let i = 0; i < MAX_SHELLS + 5; i++) {
      record.added(shell(`s${i}`, 1000 + i));
    }
    expect(record.list()).toHaveLength(MAX_SHELLS);
    expect(record.list()[0].pid).toBe(1005);
  });

  it('a clean quit removes the record once its shells are gone, and keeps it while one still runs', () => {
    const quiet = setup();
    quiet.record.added(shell('s1', 11));
    expect(quiet.record.close()).toBe(true);
    expect(quiet.files.files.size).toBe(0);
    quiet.record.added(shell('late', 13));
    expect(quiet.files.files.size).toBe(0);

    const stubborn = setup({ alive: (pid) => pid === 11 });
    stubborn.record.added(shell('s1', 11));
    expect(stubborn.record.close()).toBe(false);
    expect(stubborn.files.files.has(stubborn.record.file)).toBe(true);
  });

  it('two instances side by side never share a file, even with the same pid', () => {
    expect(recordFileName(900, 'a1')).not.toBe(recordFileName(900, 'b2'));
    const a = setup({ instanceId: 'a1' });
    const b = setup({ instanceId: 'b2' });
    expect(a.record.file).not.toBe(b.record.file);
  });

  it('a failed write never fails a spawn and is logged once', () => {
    const { record, files, logs } = setup();
    files.failing = true;
    expect(() => {
      record.added(shell('s1', 11));
      record.added(shell('s2', 12));
    }).not.toThrow();
    expect(logs).toHaveLength(1);
  });
});
