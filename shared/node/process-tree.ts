/**
 * Ends a child process and every program it started; a plain kill would leave those running. Node only, so the
 * window's typechecks leave `shared/node/` out. The platform and the calls come in through a seam, so the specs
 * cover both systems on either one.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';

export interface KillSeam {
  readonly windows: boolean;
  /** `failed` runs when `taskkill` could not be started, `over` when it has ended. */
  readonly taskkill: (args: readonly string[], failed: () => void, over: () => void) => void;
  /** `taskkill` returns when it is done. */
  readonly waited?: boolean;
  readonly kill: (pid: number, signal: NodeJS.Signals) => void;
}

export interface KillOptions {
  /** What the process group gets outside Windows. */
  readonly signal?: NodeJS.Signals;
  /** Outside Windows also for a child that already ended: its group can still hold programs it started. */
  readonly evenIfExited?: boolean;
}

export type TreeChild = Pick<ChildProcess, 'pid' | 'exitCode' | 'signalCode' | 'kill'>;

const REAL: KillSeam = {
  windows: process.platform === 'win32',
  taskkill: (args, failed, over) => {
    // Without a listener a failed spawn would end the app.
    spawn('taskkill', [...args], { windowsHide: true }).on('error', failed).on('exit', over);
  },
  kill: (pid, signal) => process.kill(pid, signal),
};

/** Also for a waited end elsewhere (`plugins/terminal/main/tree-kill.ts`). */
export const WAITED_LIMIT_MS = 20_000;

/**
 * For the end of the app: Windows' `taskkill` is waited for, because Windows ends it together with the app before it
 * has reached anything. The limit only keeps a quit from hanging for good. Where Windows is slow to list its processes,
 * `taskkill` takes 5 to 6 seconds even for one program; cut off before that, it leaves what the child started running.
 */
export const WAITED_KILL: KillSeam = {
  ...REAL,
  waited: true,
  taskkill: (args, failed, over) => {
    const { error } = spawnSync('taskkill', [...args], { windowsHide: true, stdio: 'ignore', timeout: WAITED_LIMIT_MS });
    (error === undefined ? over : failed)();
  },
};

/** The children a `taskkill` is on its way to. */
const underWay = new WeakSet<TreeChild>();

/**
 * Windows ends by number, and gives the number of a program that ended to the next one that starts. So an ended child
 * is left alone there, and one `taskkill` at a time is on its way to a child. Outside Windows this reaches the whole
 * tree only for a child spawned `detached`; any other child is ended alone.
 */
export function killTree(child: TreeChild, options: KillOptions = {}, seam: KillSeam = REAL): void {
  const ended = child.exitCode !== null || child.signalCode !== null;
  if (child.pid === undefined || (ended && (seam.windows || options.evenIfExited !== true))) {
    return;
  }
  const signal = options.signal ?? 'SIGTERM';
  if (seam.windows) {
    killByNumber(child, child.pid, signal, seam);
    return;
  }
  try {
    seam.kill(-child.pid, signal);
  } catch {
    child.kill(signal);
  }
}

function killByNumber(child: TreeChild, pid: number, signal: NodeJS.Signals, seam: KillSeam): void {
  if (underWay.has(child) && seam.waited !== true) {
    return;
  }
  underWay.add(child);
  const over = (): void => void underWay.delete(child);
  const failed = (): void => {
    over();
    child.kill(signal);
  };
  seam.taskkill(['/pid', String(pid), '/T', '/F'], failed, over);
}
