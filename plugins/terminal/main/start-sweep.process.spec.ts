import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { RecordedShell } from './leftover-shells';
import { LostShells } from './lost-shells';
import { nodeAppSweepPorts, nodeLostShellPorts, processAlive } from './process-list';
import { machineIdentity, sweepEarlierDreys } from './start-sweep';
import { killProcessTreeNow } from './tree-kill';

/**
 * D-334 with real processes: a dummy "host" starts a dummy "shell" and is killed hard, as Electron's utility process
 * is when Drey is killed; the shell lives on with the dead host as its recorded parent. The start sweep, over the real
 * process listing and `taskkill`, must end exactly that shell -- not a shell under a host that still runs (another
 * live Drey), not a shell the owner started a program from, and not an unrelated process a record names. The dummy
 * shell is started `detached`: libuv puts a plain child into a kill-on-close job of its parent, which a ConPTY shell
 * is not, and it would die with the host. Every process here is this spec's own, and only those are ended.
 */

const IDLE = 'setInterval(() => {}, 1000)';
/** Only Windows keeps the dead host as an orphan's parent; elsewhere nothing can be proven, so nothing is ended (process-list.ts). */
const PROVABLE = process.platform === 'win32';

/** The shell's own script; with `withChild` it starts one more process, as the owner would start a server. */
const SHELL_WITH_CHILD = `const { spawn } = require('node:child_process'); const c = spawn(process.execPath, ['-e', '${IDLE}'], { stdio: 'ignore', windowsHide: true, detached: true }); require('node:fs').writeFileSync(process.argv[1], String(c.pid)); ${IDLE};`;

const started: number[] = [];
let dir = '';

interface Launched {
  readonly host: ChildProcess;
  readonly line: RecordedShell;
}

async function hostWithShell(withChild = false): Promise<Launched> {
  const hostStartedAt = Date.now();
  const shellArgs = withChild ? `['-e', ${JSON.stringify(SHELL_WITH_CHILD)}, ${JSON.stringify(path.join(dir, 'child.pid'))}]` : `['-e', '${IDLE}']`;
  const script = `const { spawn } = require('node:child_process'); const c = spawn(process.execPath, ${shellArgs}, { stdio: 'ignore', windowsHide: true, detached: true }); process.stdout.write(c.pid + '\\n'); ${IDLE};`;
  const host = spawn(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  started.push(host.pid!);
  const [chunk] = (await once(host.stdout!, 'data')) as [Buffer];
  const pid = Number(chunk.toString().trim());
  started.push(pid);
  const line: RecordedShell = { pid, hostPid: host.pid!, file: 'node.exe', startedAt: Date.now(), requestedAt: hostStartedAt, hostStartedAt, ...machineIdentity() };
  return { host, line };
}

function idle(): ChildProcess {
  const child = spawn(process.execPath, ['-e', IDLE], { stdio: 'ignore', windowsHide: true });
  started.push(child.pid!);
  return child;
}

async function killHard(child: ChildProcess): Promise<void> {
  const gone = once(child, 'exit');
  child.kill('SIGKILL');
  await gone;
}

function sweep(log: (line: string) => void = () => undefined) {
  return sweepEarlierDreys({ dir, ownPid: process.pid, platform: process.platform, ports: nodeAppSweepPorts, ...machineIdentity(), log });
}

const record = (ownerPid: number, lines: RecordedShell[]): void =>
  fs.writeFileSync(path.join(dir, `${ownerPid}-proc.jsonl`), lines.map((l) => `${JSON.stringify(l)}\n`).join(''));

afterEach(() => {
  // Only what this spec started (the child pid a dummy shell wrote down included).
  const childFiles = dir === '' ? [] : fs.readdirSync(dir).filter((n) => n === 'child.pid');
  const children = childFiles.map((n) => Number(fs.readFileSync(path.join(dir, n), 'utf8')));
  for (const pid of [...started.splice(0), ...children]) {
    if (processAlive(pid) && !PROVABLE) {
      process.kill(pid, 'SIGKILL');
    } else if (processAlive(pid)) {
      spawnSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    }
  }
  if (dir !== '') {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('the start sweep over real processes (D-334)', () => {
  it('ends the shell of a host killed hard, and nothing of a live host or an unrelated process', async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terminal-start-sweep-proc-'));
    const dead = await hostWithShell();
    const live = await hostWithShell();
    const stranger = idle();
    const owner = idle();
    // A line that names an unrelated live process under the dead host: its parent gives it away.
    record(owner.pid!, [dead.line, live.line, { ...dead.line, pid: stranger.pid! }]);

    await killHard(owner);
    await killHard(dead.host);
    expect(processAlive(dead.line.pid)).toBe(true);

    const logs: string[] = [];
    const result = await sweep((l) => logs.push(l));

    expect(result.ended).toEqual(PROVABLE ? [`shell node.exe ${dead.line.pid}`] : []);
    expect(processAlive(dead.line.pid)).toBe(!PROVABLE);
    expect(processAlive(live.line.pid)).toBe(true);
    expect(processAlive(stranger.pid!)).toBe(true);
    expect(logs).toHaveLength(PROVABLE ? 1 : 0);
    // The live host's shell still runs, so the record stays for a later start.
    expect(fs.existsSync(path.join(dir, `${owner.pid}-proc.jsonl`))).toBe(true);
  }, 60_000);

  it('leaves a leftover shell running when a program was started from it', async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terminal-start-sweep-proc-'));
    const busy = await hostWithShell(true);
    const owner = idle();
    record(owner.pid!, [busy.line]);
    const childFile = path.join(dir, 'child.pid');
    await expect.poll(() => fs.existsSync(childFile) && fs.readFileSync(childFile, 'utf8') !== '', { timeout: 20_000 }).toBe(true);
    const childPid = Number(fs.readFileSync(childFile, 'utf8'));
    await killHard(owner);
    await killHard(busy.host);

    const logs: string[] = [];
    const result = await sweep((l) => logs.push(l));

    expect(result.ended).toEqual([]);
    expect(result.kept).toEqual(PROVABLE ? [`node.exe ${busy.line.pid} (node.exe)`] : []);
    expect(logs).toEqual(PROVABLE ? [expect.stringContaining(`left the shell node.exe ${busy.line.pid}`)] : []);
    expect(processAlive(busy.line.pid)).toBe(true);
    expect(processAlive(childPid)).toBe(true);
  }, 60_000);

  // Off Windows the shell's process group ends at the crash already; a program that left the group is not found.
  it('by the quit of the same Drey ends the shell of a crashed host (on Windows with its program), and no other process', async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terminal-start-sweep-proc-'));
    const busy = await hostWithShell(true);
    const live = await hostWithShell();
    const childFile = path.join(dir, 'child.pid');
    await expect.poll(() => fs.existsSync(childFile) && fs.readFileSync(childFile, 'utf8') !== '', { timeout: 20_000 }).toBe(true);
    const childPid = Number(fs.readFileSync(childFile, 'utf8'));
    const shells = new LostShells({ platform: process.platform, endTreeNow: killProcessTreeNow, ports: nodeLostShellPorts });
    await killHard(busy.host);
    shells.lost([{ sessionId: 'a', pid: busy.line.pid, hostPid: busy.line.hostPid, file: 'node.exe', requestedAt: busy.line.requestedAt!, hostStartedAt: busy.line.hostStartedAt }]);
    shells.endAll([busy.line, live.line], Date.now() + 30_000);
    await expect.poll(() => processAlive(busy.line.pid) || (PROVABLE && processAlive(childPid)), { timeout: 10_000 }).toBe(false);
    expect(processAlive(live.line.pid)).toBe(true);
  }, 60_000);

  it('leaves a record alone while its owner runs', async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terminal-start-sweep-proc-'));
    const shell = await hostWithShell();
    const owner = idle();
    await killHard(shell.host);
    record(owner.pid!, [shell.line]);
    expect(await sweep()).toEqual({ ended: [], skipped: [], kept: [], removed: [] });
    expect(processAlive(shell.line.pid)).toBe(true);
  }, 60_000);
});
