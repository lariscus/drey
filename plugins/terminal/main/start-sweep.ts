import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { sweepRecordedShells, type AppSweepPorts, type AppSweepResult } from './leftover-plan';
import { parseRecord, type RecordedShell } from './leftover-shells';

/**
 * The sweep at Drey's start (D-334, option B): the shells an earlier Drey left when it was killed hard (Task Manager,
 * a crash) and so ran none of its own quit. It reads the records other Dreys left in the record folder
 * (`instance-record.ts`) and ends, with the same proof as the e2e suite (`classifyLeftover`, under `APP_RULES`), only
 * what is provably theirs, by exact pid, and never a shell the owner started something from (`leftover-plan.ts`).
 *
 * Never another live Drey's shell, by two independent proofs: (1) a record whose owner (the main process named in
 * its file name) still runs is not read at all; a reused owner pid counts as running, which only defers the record.
 * (2) Within a record, a process is ended only when its recorded host is gone, it is that host's child, it was created
 * between the recorded spawn request and its answer (after the host's own start), and it is the recorded program or a
 * console host. A live Drey's shells have a live host; a pid a dead shell's number was reused for was created later,
 * or has another parent or program. Pids mean nothing across a reboot or on another machine (the folder roams with
 * the profile): a record written under another boot time or host name is removed without ending anything.
 *
 * Windows only: there a process keeps its parent's pid after that parent died. On macOS and Linux an orphan is
 * re-parented, so "a child of the recorded host" cannot be proven; nothing is read or ended there.
 */

/** Records of a dead owner that still name a running pid are retried at later starts for this long. */
export const RECORD_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** A record larger than this is no record of ours (at most 256 short lines). */
export const RECORD_MAX_BYTES = 256 * 1024;
/** At most this many records are read per start. */
export const MAX_RECORDS_PER_START = 32;
/** How far two readings of the boot time (`Date.now() - uptime`, whole seconds) may lie apart in one boot. */
export const BOOT_TOLERANCE_MS = 30_000;

const NAME = /^(\d+)-([0-9a-z-]+)\.(jsonl|tmp)$/i;

/** The owner pid and kind of a record file name, or null for a file that is no record. */
export function parseRecordName(name: string): { readonly ownerPid: number; readonly temporary: boolean } | null {
  const match = NAME.exec(name);
  if (match === null) {
    return null;
  }
  const ownerPid = Number(match[1]);
  return Number.isSafeInteger(ownerPid) && ownerPid > 0 ? { ownerPid, temporary: match[3].toLowerCase() === 'tmp' } : null;
}

export interface SweepFiles {
  list(dir: string): Promise<string[]>;
  stat(file: string): Promise<{ readonly size: number; readonly mtimeMs: number }>;
  read(file: string): Promise<string>;
  remove(file: string): Promise<void>;
}

export const nodeSweepFiles: SweepFiles = {
  list: (dir) => fs.readdir(dir),
  stat: (file) => fs.stat(file),
  read: (file) => fs.readFile(file, 'utf8'),
  remove: (file) => fs.rm(file, { force: true }),
};

export interface StartSweepOptions {
  readonly dir: string;
  /** This Drey's main process: its own record is never read. */
  readonly ownPid: number;
  readonly platform: NodeJS.Platform;
  readonly ports: AppSweepPorts;
  /** This boot's time and this machine's name (`machineIdentity`): a record of another is removed unread. */
  readonly boot: number;
  readonly machine: string;
  readonly files?: SweepFiles;
  readonly now?: () => number;
  /** One line per ended process. */
  readonly log: (line: string) => void;
}

export interface StartSweepResult extends AppSweepResult {
  /** The record files removed (settled, corrupt, outdated or temporary). */
  readonly removed: string[];
}

/**
 * This boot and this machine: the boot time as `Date.now() - uptime` (Windows counts sleep in the uptime, so it holds
 * across a sleep; a clock set back moves it, which only drops a record unread) and the host name. No new dependency.
 */
export function machineIdentity(now: number = Date.now(), uptimeSeconds: number = os.uptime(), hostname: string = os.hostname()): { readonly boot: number; readonly machine: string } {
  return { boot: Math.round(now - uptimeSeconds * 1000), machine: hostname };
}

/** Whether every line was written in this boot on this machine; a record from elsewhere names meaningless pids. */
export function fromThisBoot(shells: readonly RecordedShell[], boot: number, machine: string): boolean {
  return shells.every((s) => s.machine === machine && s.boot !== undefined && Math.abs(s.boot - boot) <= BOOT_TOLERANCE_MS);
}

/** Sweeps one dead owner's record; whether the file may go. */
async function sweepRecord(file: string, options: StartSweepOptions, into: { ended: string[]; skipped: string[]; kept: string[] }): Promise<boolean> {
  const files = options.files ?? nodeSweepFiles;
  const now = options.now ?? Date.now;
  const info = await files.stat(file);
  if (info.size > RECORD_MAX_BYTES) {
    return true;
  }
  const shells = parseRecord(await files.read(file));
  if (!fromThisBoot(shells, options.boot, options.machine)) {
    return true;
  }
  const result = await sweepRecordedShells(shells, options.ports);
  into.ended.push(...result.ended);
  into.skipped.push(...result.skipped);
  into.kept.push(...result.kept);
  for (const line of result.ended) {
    options.log(`terminal: ended the ${line} an earlier Drey left running (it did not quit normally)`);
  }
  for (const line of result.kept) {
    options.log(`terminal: left the shell ${line} an earlier Drey left running: programs started from it still run`);
  }
  const stillRunning = shells.some((shell) => options.ports.alive(shell.pid));
  return !stillRunning || now() - info.mtimeMs > RECORD_MAX_AGE_MS;
}

/** Reads every other Drey's record in `dir` and ends what is provably left over. Never throws. */
export async function sweepEarlierDreys(options: StartSweepOptions): Promise<StartSweepResult> {
  const out = { ended: [] as string[], skipped: [] as string[], kept: [] as string[], removed: [] as string[] };
  if (options.platform !== 'win32') {
    return out;
  }
  const files = options.files ?? nodeSweepFiles;
  let names: string[];
  try {
    names = (await files.list(options.dir)).sort();
  } catch {
    return out;
  }
  let read = 0;
  for (const name of names) {
    const parsed = parseRecordName(name);
    if (parsed === null || parsed.ownerPid === options.ownPid || options.ports.alive(parsed.ownerPid)) {
      continue;
    }
    if (!parsed.temporary && read++ >= MAX_RECORDS_PER_START) {
      continue;
    }
    const file = path.join(options.dir, name);
    try {
      if (parsed.temporary || (await sweepRecord(file, options, out))) {
        await files.remove(file);
        out.removed.push(name);
      }
    } catch {
      // A record that cannot be read now is tried again at the next start.
    }
  }
  return out;
}
