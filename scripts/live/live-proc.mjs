/**
 * req-1012: the apps the launcher starts and stops. A build runs as `electron.exe <slot>` from the slot's
 * own Electron (the same unpackaged start as `npm run app`), detached so it outlives the launcher, its output in a
 * log of the live home.
 *
 * A process is known by its identity, never by its pid alone: `{ pid, processStart }`, the start time Windows reports
 * for it, recorded when the launcher started it. A pid that runs another image or started at another time is a
 * reused pid — taken as not running, never closed, never killed. Closing is the clean close (`taskkill /PID` without
 * `/F` posts WM_CLOSE: Drey's save-before-exit prompt); `kill` (`/F`, never `/T` — a build's tree holds the Drey
 * Service it started) is only ever used on a trial whose window never showed. Never anything by name.
 */
import { execFileSync, spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, realpathSync } from 'node:fs';
import path from 'node:path';

/** The default command of a slot: its own Electron, the slot as the app folder. */
export function electronCommand(slotDir) {
  const exe = process.platform === 'win32' ? 'electron.exe' : 'electron';
  return { file: path.join(slotDir, 'node_modules', 'electron', 'dist', exe), args: [slotDir] };
}

/** The image of a Drey build: the slot's Electron (`Get-Process` names it without `.exe`). */
export const ELECTRON_IMAGE = /^electron$/i;
/** The image of a launcher: Electron as Node (from a build) or the checkout's Node. */
export const LAUNCHER_IMAGE = /^(electron|node)$/i;

/** The marks of a live build; no child of a launcher inherits them unless it is given them. */
export const LIVE_MARKS = ['DREY_LIVE_HOME', 'DREY_LIVE_BUILD', 'DREY_LIVE_TRIAL'];

export function pidAlive(pid) {
  if (typeof pid !== 'number' || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

/** From `/proc`: the image, and the start time in clock ticks since boot (field 22 of `stat`, counted after the `(comm)`). */
function linuxIdentity(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const startedAt = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19];
    return { name: path.basename(readlinkSync(`/proc/${pid}/exe`)), startedAt };
  } catch {
    return null; // gone, or a zombie
  }
}

/** `{ name, startedAt }` of a live pid (Windows: `Get-Process`), or null when it is gone. */
export function processIdentity(pid) {
  if (!pidAlive(pid)) {
    return null;
  }
  if (process.platform === 'linux') {
    return linuxIdentity(pid);
  }
  if (process.platform !== 'win32') {
    return { name: 'process', startedAt: 'unknown' };
  }
  try {
    const script = `$p = Get-Process -Id ${Number(pid)} -ErrorAction SilentlyContinue; if ($p) { $p.ProcessName + '|' + $p.StartTime.ToUniversalTime().ToString('o') }`;
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true }).trim();
    const cut = out.indexOf('|');
    return cut < 0 ? null : { name: out.slice(0, cut), startedAt: out.slice(cut + 1) };
  } catch {
    return null;
  }
}

/**
 * A program that runs from `folder` or works in it, as its pid, or null. Linux only: Windows itself refuses to rename such
 * a folder. A process of another user cannot be read and is not seen.
 */
export function programInside(folder) {
  if (process.platform !== 'linux') {
    return null;
  }
  const dir = realpathSync(folder);
  const inside = (link) => {
    try {
      const target = readlinkSync(link);
      return target === dir || target.startsWith(`${dir}/`);
    } catch {
      return false;
    }
  };
  return readdirSync('/proc').filter((name) => /^\d+$/.test(name)).find((pid) => inside(`/proc/${pid}/exe`) || inside(`/proc/${pid}/cwd`)) ?? null;
}

/** Whether a recorded `{ pid, processStart }` still names the process it was recorded for. */
export function sameProcess(record, identity, image) {
  return record !== null && record !== undefined && typeof record.processStart === 'string' && identity !== null && image.test(identity.name) && identity.startedAt === record.processStart;
}

export class LiveProcesses {
  constructor({ command = electronCommand, sleep, image = ELECTRON_IMAGE, identity = processIdentity } = {}) {
    this.command = command;
    this.image = image;
    this.identity = identity;
    this.sleep = sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  /**
   * Starts a slot's app: `{ pid, processStart, exited }`, `exited` resolving with its exit code if it ends while the
   * launcher lives. Only the marks in `env` reach it — never the ones the launcher itself was started with.
   */
  start(slotDir, { env, logFile }) {
    mkdirSync(path.dirname(logFile), { recursive: true });
    const out = openSync(logFile, 'a');
    const { file, args } = this.command(slotDir);
    const childEnv = { ...process.env };
    for (const name of [...LIVE_MARKS, 'ELECTRON_RUN_AS_NODE']) {
      delete childEnv[name];
    }
    Object.assign(childEnv, env);
    let child;
    try {
      child = spawn(file, args, { cwd: slotDir, env: childEnv, detached: true, stdio: ['ignore', out, out], windowsHide: false });
    } finally {
      closeSync(out);
    }
    const exited = new Promise((resolve) => {
      child.once('exit', (code) => resolve({ code }));
      child.once('error', (error) => resolve({ code: null, error: error.message }));
    });
    child.unref();
    const pid = child.pid ?? 0;
    return { pid, processStart: this.identity(pid)?.startedAt ?? null, exited };
  }

  /** Whether the recorded process runs: pid, start time and image all match. A stale record is not running. */
  running(record, image = this.image) {
    return record !== null && record !== undefined && sameProcess(record, this.identity(record.pid), image);
  }

  /** Ends a trial whose window never showed and that ignored the clean close: only the recorded process. */
  kill(record) {
    if (!this.running(record)) {
      return;
    }
    if (process.platform === 'win32') {
      try {
        execFileSync('taskkill', ['/PID', String(record.pid), '/F'], { stdio: 'ignore', windowsHide: true });
      } catch {
        // gone meanwhile
      }
    } else {
      process.kill(record.pid, 'SIGKILL');
    }
  }

  /** The clean close of a recorded app; true once it is gone, false while it stays (he answered Cancel to the prompt). */
  async stop(record, waitMs = 120_000) {
    if (!this.running(record)) {
      return true;
    }
    if (process.platform === 'win32') {
      try {
        execFileSync('taskkill', ['/PID', String(record.pid)], { stdio: 'ignore', windowsHide: true });
      } catch {
        // answered when the window is already closing; the wait below decides
      }
    } else {
      process.kill(record.pid, 'SIGTERM');
    }
    for (let waited = 0; waited < waitMs; waited += 250) {
      if (!pidAlive(record.pid)) {
        return true;
      }
      await this.sleep(250);
    }
    return false;
  }
}
