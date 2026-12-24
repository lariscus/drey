/**
 * Ends a child process and every program it started; a plain kill would leave those running. Node only, so the
 * window's typechecks leave `shared/node/` out. The platform and the calls come in through a seam, so the specs
 * cover both systems on either one.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';

export interface KillSeam {
  readonly windows: boolean;
  /** `failed` runs when `taskkill` could not be started. */
  readonly taskkill: (args: readonly string[], failed: () => void) => void;
  readonly kill: (pid: number, signal: NodeJS.Signals) => void;
}

export interface KillOptions {
  /** What the process group gets outside Windows. */
  readonly signal?: NodeJS.Signals;
  /** Also for a child that already ended: its group can still hold programs it started. */
  readonly evenIfExited?: boolean;
}

export type TreeChild = Pick<ChildProcess, 'pid' | 'exitCode' | 'signalCode' | 'kill'>;

const REAL: KillSeam = {
  windows: process.platform === 'win32',
  taskkill: (args, failed) => {
    // Without a listener a failed spawn would end the app.
    spawn('taskkill', [...args], { windowsHide: true }).on('error', failed);
  },
  kill: (pid, signal) => process.kill(pid, signal),
};

/**
 * For the end of the app: Windows' `taskkill` is waited for, because Windows ends it together with the app before it
 * has reached anything. The limit is far above what it takes, so a quit never hangs on it.
 */
export const WAITED_KILL: KillSeam = {
  ...REAL,
  taskkill: (args, failed) => {
    if (spawnSync('taskkill', [...args], { windowsHide: true, stdio: 'ignore', timeout: 5000 }).error !== undefined) {
      failed();
    }
  },
};

/**
 * Outside Windows this reaches the whole tree only for a child spawned `detached`; any other child is ended alone.
 */
export function killTree(child: TreeChild, options: KillOptions = {}, seam: KillSeam = REAL): void {
  const ended = child.exitCode !== null || child.signalCode !== null;
  if (child.pid === undefined || (ended && options.evenIfExited !== true)) {
    return;
  }
  const signal = options.signal ?? 'SIGTERM';
  if (seam.windows) {
    seam.taskkill(['/pid', String(child.pid), '/T', '/F'], () => child.kill(signal));
    return;
  }
  try {
    seam.kill(-child.pid, signal);
  } catch {
    child.kill(signal);
  }
}
