import { execFile, execFileSync, spawnSync } from 'node:child_process';
import type { AppSweepPorts } from './leftover-plan';
import type { ProcessInfo, ShellSweepPorts } from './leftover-shells';
import type { LostShellPorts } from './lost-shells';
import { endArgs, wasEnded } from './process-end';
import { listArgs, type Listing } from './process-listing';
import { createdAt, LinuxFamily, listProcesses } from './linux-processes';
import { helperEnvironment } from './run-job/job-script';

/**
 * The process facts the leftover proof needs (`leftover-shells.ts`), Windows only but for {@link familyOf}: a process's parent pid and
 * creation time (`process-listing.ts`), and the end of a listed process (`process-end.ts`). On Windows a process keeps its parent's pid after
 * that parent is gone, which is what lets "a child of the recorded host" be proven at all; elsewhere an orphan is
 * re-parented and the proof cannot be made, so every listing there is empty and nothing is ended.
 */

const QUERY_TIMEOUT_MS = 30_000;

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

const options = (timeout: number) => ({ encoding: 'utf8' as const, windowsHide: true, timeout, maxBuffer: 16 * 1024 * 1024, env: helperEnvironment(process.env) });

function listNow(listing: Listing, timeoutMs: number): string {
  return execFileSync('powershell.exe', listArgs(listing), { ...options(timeoutMs), stdio: ['ignore', 'pipe', 'ignore'] });
}

/** The processes asked for; none when they could not be listed in time. */
function list(listing: Listing, timeoutMs: number): Promise<ProcessInfo[]> {
  return new Promise((resolve) => {
    execFile('powershell.exe', listArgs(listing), options(timeoutMs), (error, stdout) => resolve(error === null ? parseProcessList(stdout) : []));
  });
}

function usable(parents: readonly number[], platform: NodeJS.Platform): boolean {
  return platform === 'win32' && parents.length > 0;
}

export function childrenOfSync(parents: readonly number[], platform: NodeJS.Platform = process.platform): ProcessInfo[] {
  if (!usable(parents, platform)) {
    return [];
  }
  try {
    return parseProcessList(listNow({ parents }, QUERY_TIMEOUT_MS));
  } catch {
    return [];
  }
}

export function childrenOf(parents: readonly number[], platform: NodeJS.Platform = process.platform): Promise<ProcessInfo[]> {
  if (!usable(parents, platform)) {
    return Promise.resolve([]);
  }
  return list({ parents }, QUERY_TIMEOUT_MS);
}

/** How long the listing before a question to the owner may take: he waits for it. */
const ASK_TIMEOUT_MS = 10_000;

/** These shells and what ends with each, on Windows one level of it; null when they could not be listed. */
export async function familyOf(shells: readonly number[], platform: NodeJS.Platform = process.platform): Promise<ProcessInfo[] | null> {
  const found = platform === 'win32' ? await list({ parents: shells, also: 'themselves' }, ASK_TIMEOUT_MS) : linuxFamilies(shells);
  return found.length > 0 ? found : null;
}

/** What lost its parent ends with the shell all the same, so everything counts as the shell's own. */
function linuxFamilies(shells: readonly number[]): ProcessInfo[] {
  const all = listProcesses() ?? [];
  return shells
    .filter((shell) => all.some(({ pid }) => pid === shell))
    .flatMap((shell) => new LinuxFamily(shell).among(all).map((one) => ({ pid: one.pid, parentPid: one.pid === shell ? one.parentPid : shell, name: one.name, createdAt: createdAt(one) })));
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
  endTree(proc) {
    if (process.platform !== 'win32') {
      return false;
    }
    return wasEnded(spawnSync('powershell.exe', endArgs([proc], true), { windowsHide: true, encoding: 'utf8' }).stdout ?? '', proc);
  },
};

/** The ports of the end at quit (`LostShells`), Windows only: one listing, one end for all, both bounded. */
export const nodeLostShellPorts: LostShellPorts = {
  alive: (pid) => processAlive(pid),
  below(parents, timeoutMs) {
    if (!usable(parents, process.platform)) {
      return [];
    }
    try {
      return parseProcessList(listNow({ parents, also: 'below' }, timeoutMs));
    } catch {
      return [];
    }
  },
  end(processes, timeoutMs) {
    if (process.platform === 'win32') {
      spawnSync('powershell.exe', endArgs(processes), { windowsHide: true, stdio: 'ignore', timeout: timeoutMs });
    }
  },
};

/** The start sweep's ports: every end is of one exact process (without its tree: a tree walk by parent pid can reach a stranger). */
export const nodeAppSweepPorts: AppSweepPorts = {
  alive: (pid) => processAlive(pid),
  childrenOf: (parents) => childrenOf(parents),
  end(proc) {
    if (process.platform !== 'win32') {
      return Promise.resolve(false);
    }
    return new Promise((resolve) => {
      execFile('powershell.exe', endArgs([proc]), { windowsHide: true, encoding: 'utf8' }, (_error, stdout) => resolve(wasEnded(stdout, proc)));
    });
  },
};
