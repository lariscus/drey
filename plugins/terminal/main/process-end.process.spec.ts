import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { afterEach, describe, expect, it } from 'vitest';
import { childrenOf, nodeAppSweepPorts, nodeLostShellPorts, nodeShellSweepPorts, parseProcessList, processAlive } from './process-list';
import { listArgs } from './process-listing';
import type { ProcessInfo } from './leftover-shells';

/** Every process here is this spec's own, and only those are ended. */
const started: ChildProcess[] = [];

async function idle(): Promise<ProcessInfo> {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true });
  started.push(child);
  await once(child, 'spawn');
  return (await childrenOf([process.pid])).find(({ pid }) => pid === child.pid)!;
}

afterEach(() => started.splice(0).forEach((child) => child.kill('SIGKILL')));

describe.runIf(process.platform === 'win32')('processes on Windows', () => {
  describe('ending a listed process', () => {
    const ways: [string, (proc: ProcessInfo) => unknown][] = [
      ['at the next start', (proc) => nodeAppSweepPorts.end(proc)],
      ['at the quit', (proc) => nodeLostShellPorts.end([proc], 30_000)],
      ['by the suite', (proc) => nodeShellSweepPorts.endTree(proc)],
    ];

    it.each(ways)('%s leaves a program alone that got the number after the listing', async (_when, end) => {
      const proc = await idle();
      await end({ ...proc, createdAt: proc.createdAt - 60_000 });
      expect(processAlive(proc.pid)).toBe(true);
      await end(proc);
      await expect.poll(() => processAlive(proc.pid), { timeout: 10_000 }).toBe(false);
    }, 60_000);

    it('says whether it ended it', async () => {
      const [one, two] = [await idle(), await idle()];
      expect(await nodeAppSweepPorts.end({ ...one, createdAt: 1 })).toBe(false);
      expect(await nodeAppSweepPorts.end(one)).toBe(true);
      expect(nodeShellSweepPorts.endTree(two)).toBe(true);
    }, 60_000);
  });

  describe('the listing', () => {
    const byWmi = (parent: number): ProcessInfo[] => parseProcessList(execFileSync('powershell.exe', listArgs({ parents: [parent] }, false), { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }));
    const sorted = (list: readonly ProcessInfo[]): ProcessInfo[] => [...list].sort((a, b) => a.pid - b.pid);

    it('gives the moment WMI gives, with which the records on disk are compared', async () => {
      const own = [await idle(), await idle()];
      expect(sorted(byWmi(process.pid).filter(({ pid }) => own.some((one) => one.pid === pid)))).toEqual(sorted(own));
    }, 60_000);

    it('leaves out no process that may not be opened: a shell without its program would be ended unasked', async () => {
      const SYSTEM = 4;
      const known = byWmi(SYSTEM);
      expect(known.length).toBeGreaterThan(0);
      expect(sorted(await childrenOf([SYSTEM]))).toEqual(sorted(known));
    }, 60_000);
  });
});
