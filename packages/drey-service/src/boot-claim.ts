import { setTimeout as pause } from 'node:timers/promises';
import { closeSync, openSync, readFileSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs';
import * as path from 'node:path';
import { compareMarks, machineProc, processMark, type ProcessMark } from './process-mark';
import { takeStaleAway } from '../../../packages/workspace/src/stale-file';
import { probeExec, processStartMs } from './process-probe';
import { readServiceLock, serviceAlive } from './service-lock';

export const BOOT_CLAIM_FILE = 'service.starting';
/** The claimer's mark (Linux), in a file of its own: a service of an older build reads the claim as a bare number. */
const CLAIM_MARK_FILE = 'service.starting.mark';
/** Clock skew between a file's stamp and a process's creation time. */
const SKEW_MS = 5_000;
/** An empty marker this young is being written this moment. */
const WRITING_MS = 10_000;
/** A Drey that changes the settings holds the claim for a moment (`home-writer.ts`): a start waits that long for it. */
const CLAIM_WAIT_MS = 2_000;
const CLAIM_LOOK_MS = 100;

/** What the claim asks of the machine. */
export interface ClaimProbe {
  alive(pid: number): boolean;
  /** The process's creation time in epoch ms, or null when it cannot be told. */
  startMs(pid: number): Promise<number | null>;
  /** What tells the process from any other that gets its number; absent or null = its creation time decides. */
  mark?(pid: number): Promise<ProcessMark | null>;
}

export function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export const machineProbe = (home: string): ClaimProbe => ({ alive: processAlive, startMs: (pid) => processStartMs(pid, probeExec(home)), mark: (pid) => processMark(pid, machineProc) });

interface Marker {
  readonly text: string;
  readonly writtenMs: number;
}

/** The marker as it lies there: whose number it holds and when it was written; null = it is gone again. */
function markerOf(file: string): Marker | null {
  try {
    return { text: readFileSync(file, 'utf8').trim(), writtenMs: statSync(file).mtimeMs };
  } catch {
    return null;
  }
}

const sameMarker = (a: Marker | null, b: Marker | null): boolean => a?.text === b?.text && a?.writtenMs === b?.writtenMs;

/**
 * Whether the process that wrote `pid` down at `writtenMs` is still there. Windows gives a gone process's number to
 * another program: that one was born after the writing. A birth that cannot be read counts as the writer's. A mark the
 * writer left (Linux) decides first: a birth is counted back from the clock, and moves when the clock is set.
 */
export async function stillThere(pid: number, writtenMs: number, probe: ClaimProbe, mark?: ProcessMark | null): Promise<boolean> {
  if (!probe.alive(pid)) {
    return false;
  }
  const verdict = compareMarks(mark, (await probe.mark?.(pid)) ?? null);
  if (verdict !== null) {
    return verdict === 'same';
  }
  const born = await probe.startMs(pid);
  return born === null || Number.isNaN(writtenMs) || born <= writtenMs + SKEW_MS;
}

/** The mark beside the claim; null where none was left, or it does not read. */
function claimMarkOf(home: string): ProcessMark | null {
  try {
    return JSON.parse(readFileSync(path.join(home, CLAIM_MARK_FILE), 'utf8')) as ProcessMark | null;
  } catch {
    return null;
  }
}

/** A claim holds without its mark: its writer is told by its birth then. */
function leaveMark(home: string, mark: ProcessMark | null): void {
  if (mark !== null) {
    try {
      writeFileSync(path.join(home, CLAIM_MARK_FILE), JSON.stringify(mark));
    } catch {
      // The claim itself stands.
    }
  }
}

/** Whether another service is starting right now: the marker's process lives and is the one that wrote it. */
async function isStarting(home: string, marker: Marker, probe: ClaimProbe): Promise<boolean> {
  if (marker.text === '') {
    return Math.abs(Date.now() - marker.writtenMs) < WRITING_MS; // dated far ahead, the clock was set back since
  }
  const pid = Number(marker.text);
  return Number.isInteger(pid) && pid > 0 && pid !== process.pid && (await stillThere(pid, marker.writtenMs, probe, claimMarkOf(home)));
}

/** Whether a service of another process starts in `home` right now. */
export async function bootUnderway(home: string, probe: ClaimProbe = machineProbe(home)): Promise<boolean> {
  const marker = markerOf(path.join(home, BOOT_CLAIM_FILE));
  return marker !== null && (await isStarting(home, marker, probe));
}

/** The boot claim (`service.starting`): true when this process may start the service in `home`. */
export async function claimBoot(home: string, probe: ClaimProbe = machineProbe(home)): Promise<boolean> {
  const file = path.join(home, BOOT_CLAIM_FILE);
  const own = (await probe.mark?.(process.pid)) ?? null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const fd = openSync(file, 'wx');
      writeSync(fd, String(process.pid));
      closeSync(fd);
      leaveMark(home, own);
      return true;
    } catch {
      const marker = markerOf(file);
      if (marker !== null) {
        if (await isStarting(home, marker, probe)) {
          return false;
        }
        takeStaleAway(file, () => sameMarker(markerOf(file), marker));
      }
    }
  }
  return false;
}

/** Ends this process's own claim; another start's marker stays. */
export function releaseBoot(home: string): void {
  const file = path.join(home, BOOT_CLAIM_FILE);
  if (markerOf(file)?.text === String(process.pid)) {
    rmSync(path.join(home, CLAIM_MARK_FILE), { force: true }); // first: behind the claim it may be the next one's
    rmSync(file, { force: true });
  }
}

/**
 * Null when this process may start the service (it holds the claim then), else the line that says why not. The lock is
 * read again under the claim: another service may have come up, and ended its own claim, while the marker was judged.
 */
export async function whyNotStart(home: string, probe?: ClaimProbe, waitMs = CLAIM_WAIT_MS): Promise<string | null> {
  const running = async (): Promise<string | null> => {
    const lock = await readServiceLock(home);
    return lock !== null && (await serviceAlive(lock)) ? `Drey Service is already running (pid ${lock.pid})` : null;
  };
  const before = await running();
  if (before !== null) {
    return before;
  }
  const deadline = Date.now() + waitMs;
  while (!(await claimBoot(home, probe))) {
    if (Date.now() >= deadline) {
      const other = await running();
      // The look took its time: the claim may be free since.
      if (other === null && (await claimBoot(home, probe))) {
        break;
      }
      return other ?? 'another Drey Service is starting in this home';
    }
    await pause(CLAIM_LOOK_MS);
  }
  const now = await running();
  if (now !== null) {
    releaseBoot(home);
  }
  return now;
}
