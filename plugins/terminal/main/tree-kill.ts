import { execFile, spawnSync } from 'node:child_process';
import { WAITED_LIMIT_MS } from '../../../shared/node/process-tree';
import { endLinuxFamily, endLinuxFamilyNow } from './linux-end';
import { processAlive } from './process-list';

/** How long `taskkill` may take, also while Drey quits. A process it waits for could hold it up, and the terminal with it. */
const END_TIMEOUT_MS = WAITED_LIMIT_MS;
/** `taskkill`: no such process. It ended by itself. */
const GONE = 128;
const LOOK_MS = 20;

interface TaskkillAnswer {
  readonly code: number | null;
  readonly detail: string;
}

const argsFor = (pid: number): string[] => ['/PID', String(pid), '/T', '/F'];

/** Runs a program for `timeoutMs` at most; `code` is null when it did not end by itself. */
export function runBounded(file: string, args: readonly string[], timeoutMs: number): Promise<TaskkillAnswer> {
  return new Promise((resolve) => {
    execFile(file, [...args], { windowsHide: true, timeout: timeoutMs, killSignal: 'SIGKILL' }, (error, _stdout, stderr) => {
      if (error === null) {
        resolve({ code: 0, detail: '' });
        return;
      }
      const code = typeof error.code === 'number' ? error.code : null;
      resolve({ code, detail: error.killed === true ? `no answer after ${timeoutMs} ms` : stderr.trim() || error.message });
    });
  });
}

const failure = ({ code, detail }: TaskkillAnswer): string | null => (code === 0 || code === GONE ? null : detail);

/**
 * Ends a process and every process it started (req-988's Stop): `taskkill /T /F` on Windows, which
 * walks the children by parent id — a window a build started is ended too, not only what is attached to the
 * console —, on Linux what it started and what is left in its session (`linux-end.ts`). Resolves in bounded time,
 * with null, or with why some of them may still run; a process that is already gone is no error.
 */
export async function killProcessTree(
  pid: number,
  platform: NodeJS.Platform = process.platform,
  taskkill: (args: readonly string[]) => Promise<TaskkillAnswer> = (args) => runBounded('taskkill.exe', args, END_TIMEOUT_MS),
): Promise<string | null> {
  if (!Number.isInteger(pid) || pid <= 0) {
    return null;
  }
  if (platform === 'linux') {
    return endLinuxFamily(pid);
  }
  return platform === 'win32' ? failure(await taskkill(argsFor(pid))) : endGroup(pid);
}

/**
 * The same end, waited for before it returns: Drey's quit, where the PTY host goes right after and nothing async
 * would still run.
 */
export function killProcessTreeNow(pid: number, platform: NodeJS.Platform = process.platform, timeoutMs: number = END_TIMEOUT_MS): string | null {
  if (!Number.isInteger(pid) || pid <= 0) {
    return null;
  }
  if (platform === 'linux') {
    return endLinuxFamilyNow(pid, timeoutMs);
  }
  if (platform !== 'win32') {
    return endGroup(pid);
  }
  const { status, error, stderr } = spawnSync('taskkill.exe', argsFor(pid), { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8', timeout: timeoutMs });
  return failure({ code: status, detail: error?.message ?? (stderr.trim() || `exit ${status}`) });
}

/**
 * Waits on Windows until a process that was told to stop has ended, without giving way to anything else: Drey's quit.
 * False when it still runs after `waitMs`, and elsewhere, where an ended child counts as running until Drey looks after it.
 */
export function endsByItself(pid: number, waitMs: number, platform: NodeJS.Platform = process.platform): boolean {
  if (platform !== 'win32') {
    return false;
  }
  const pause = new Int32Array(new SharedArrayBuffer(4));
  for (const until = Date.now() + waitMs; processAlive(pid); Atomics.wait(pause, 0, 0, LOOK_MS)) {
    if (Date.now() >= until) {
      return false;
    }
  }
  return true;
}

/** Where nothing tells what a process started: its group, node-pty starts each shell as the leader of one. */
function endGroup(pid: number): null {
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    // Gone already, or no group of its own.
  }
  return null;
}
