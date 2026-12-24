import { promises as fsp } from 'node:fs';
import type { ProcessMark } from './process-mark-type';

export type { ProcessMark } from './process-mark-type';

/** Reads a file of `/proc`. */
export type ProcRead = (file: string) => Promise<string>;

/** Linux has `/proc`; elsewhere a program is told by its creation time alone. */
export const machineProc: ProcRead | null = process.platform === 'linux' ? (file) => fsp.readFile(file, 'utf8') : null;

/** `starttime` in `/proc/<pid>/stat`, counted from the field behind the program's name (which may hold blanks and brackets). */
const START_TICKS = 19;

/** The program that has the number now; null where there is no `/proc`, or no such program. */
export async function processMark(pid: number, read: ProcRead | null): Promise<ProcessMark | null> {
  if (read === null || !Number.isInteger(pid) || pid <= 0) {
    return null;
  }
  try {
    const [boot, stat] = await Promise.all([read('/proc/sys/kernel/random/boot_id'), read(`/proc/${pid}/stat`)]);
    const ticks = Number(stat.slice(stat.lastIndexOf(')') + 1).trim().split(/\s+/)[START_TICKS]);
    return boot.trim() === '' || !Number.isSafeInteger(ticks) ? null : { pid, boot: boot.trim(), ticks };
  } catch {
    return null;
  }
}

/** What a recorded mark says of the program that has `pid` now; null = nothing, and its birth decides. */
export type MarkVerdict = 'same' | 'other' | null;

export async function markVerdict(pid: number, recorded: ProcessMark | undefined, read: ProcRead | null): Promise<MarkVerdict> {
  if (recorded?.pid !== pid) {
    return null;
  }
  return compareMarks(recorded, await processMark(pid, read));
}

/** Two marks of one number: the same program, or another; null when one of them is missing. */
export function compareMarks(recorded: ProcessMark | null | undefined, now: ProcessMark | null): MarkVerdict {
  if (recorded === null || recorded === undefined || now === null || recorded.pid !== now.pid) {
    return null;
  }
  return now.boot === recorded.boot && now.ticks === recorded.ticks ? 'same' : 'other';
}
