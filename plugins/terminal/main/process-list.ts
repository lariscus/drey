import { execFile, execFileSync, spawnSync } from 'node:child_process';
import type { AppSweepPorts } from './leftover-plan';
import type { ProcessInfo, ShellSweepPorts } from './leftover-shells';
import type { LostShellPorts } from './lost-shells';

/**
 * The process facts the leftover proof needs (`leftover-shells.ts`), Windows only: a process's parent pid and
 * creation time through CIM, ending a tree through `taskkill /T /F`. On Windows a process keeps its parent's pid after
 * that parent is gone, which is what lets "a child of the recorded host" be proven at all; elsewhere an orphan is
 * re-parented and the proof cannot be made, so every listing there is empty and nothing is ended.
 */

const QUERY_TIMEOUT_MS = 30_000;

function listScript(where: string): string {
  return (
    `ConvertTo-Json -Compress -InputObject @(Get-CimInstance Win32_Process${where} | Where-Object { $_.CreationDate } | ForEach-Object { ` +
    `[pscustomobject]@{ pid = $_.ProcessId; parentPid = $_.ParentProcessId; name = $_.Name; ` +
    `createdAt = ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() } })`
  );
}

/** The children of `parents` (`themselves` too), or every process without them. */
function powershellArgs(parents?: readonly number[], themselves = false): string[] {
  const fields = themselves ? ['ParentProcessId', 'ProcessId'] : ['ParentProcessId'];
  const where = parents === undefined ? '' : ` -Filter '${parents.flatMap((pid) => fields.map((field) => `${field}=${Math.trunc(pid)}`)).join(' OR ')}'`;
  return ['-NoProfile', '-NonInteractive', '-Command', listScript(where)];
}

/** The listing's JSON; anything unreadable is no process. */
export function parseProcessList(out: string): ProcessInfo[] {
  try {
    const value = JSON.parse(out.trim() || '[]') as unknown;
    if (!Array.isArray(value)) {
      return [];
    }
    return value.filter(
      (p): p is ProcessInfo =>
        typeof p === 'object' && p !== null && Number.isInteger((p as ProcessInfo).pid) && Number.isInteger((p as ProcessInfo).parentPid) && typeof (p as ProcessInfo).name === 'string' && Number.isFinite((p as ProcessInfo).createdAt),
    );
  } catch {
    return [];
  }
}

function usable(parents: readonly number[], platform: NodeJS.Platform): boolean {
  return platform === 'win32' && parents.length > 0;
}

export function childrenOfSync(parents: readonly number[], platform: NodeJS.Platform = process.platform): ProcessInfo[] {
  if (!usable(parents, platform)) {
    return [];
  }
  try {
    return parseProcessList(execFileSync('powershell.exe', powershellArgs(parents), { encoding: 'utf8', windowsHide: true, timeout: QUERY_TIMEOUT_MS }));
  } catch {
    return [];
  }
}

export function childrenOf(parents: readonly number[], platform: NodeJS.Platform = process.platform): Promise<ProcessInfo[]> {
  if (!usable(parents, platform)) {
    return Promise.resolve([]);
  }
  return new Promise((resolve) => {
    execFile('powershell.exe', powershellArgs(parents), { encoding: 'utf8', windowsHide: true, timeout: QUERY_TIMEOUT_MS }, (error, stdout) => {
      resolve(error === null ? parseProcessList(stdout) : []);
    });
  });
}

/** How long the listing before a question to the owner may take: he waits for it. */
const ASK_TIMEOUT_MS = 10_000;

/** These processes and their children; null when they could not be listed. Windows only. */
export function familyOf(parents: readonly number[]): Promise<ProcessInfo[] | null> {
  return new Promise((resolve) => {
    execFile('powershell.exe', powershellArgs(parents, true), { encoding: 'utf8', windowsHide: true, timeout: ASK_TIMEOUT_MS }, (error, stdout) => {
      const found = error === null ? parseProcessList(stdout) : [];
      resolve(found.length > 0 ? found : null);
    });
  });
}

/**
 * Whether a process with this pid runs (whoever it is: a reused pid answers true too). Only `ESRCH` (no such process)
 * means gone; any other error (access denied, anything unforeseen) counts as running, the side on which nothing is
 * ended and a record is only kept longer.
 */
export function processAlive(pid: number, probe: (pid: number, signal: 0) => void = (p, signal) => void process.kill(p, signal)): boolean {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    probe(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException | null)?.code !== 'ESRCH';
  }
}

export const nodeShellSweepPorts: ShellSweepPorts = {
  alive: (pid) => processAlive(pid),
  childrenOf: (parents) => childrenOfSync(parents),
  endTree(pid) {
    if (process.platform !== 'win32') {
      return false;
    }
    return spawnSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).status === 0;
  },
};

/** The ports of the end at quit (`LostShells`), Windows only: one listing, one `taskkill` for all, both bounded. */
export const nodeLostShellPorts: LostShellPorts = {
  alive: (pid) => processAlive(pid),
  processes(timeoutMs) {
    if (process.platform !== 'win32') {
      return [];
    }
    try {
      return parseProcessList(execFileSync('powershell.exe', powershellArgs(), { encoding: 'utf8', windowsHide: true, timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }));
    } catch {
      return [];
    }
  },
  end(pids, timeoutMs) {
    if (process.platform === 'win32') {
      spawnSync('taskkill.exe', [...pids.flatMap((pid) => ['/PID', String(pid)]), '/F'], { windowsHide: true, stdio: 'ignore', timeout: timeoutMs });
    }
  },
};

/** The start sweep's ports: every end is of one exact pid (no `/T`: a tree walk by parent pid can reach a stranger). */
export const nodeAppSweepPorts: AppSweepPorts = {
  alive: (pid) => processAlive(pid),
  childrenOf: (parents) => childrenOf(parents),
  end(pid) {
    if (process.platform !== 'win32') {
      return Promise.resolve(false);
    }
    return new Promise((resolve) => {
      execFile('taskkill.exe', ['/PID', String(pid), '/F'], { windowsHide: true }, (error) => resolve(error === null));
    });
  },
};
