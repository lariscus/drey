import { readdirSync, readFileSync } from 'node:fs';

/** One process as `/proc/<pid>/stat` tells of it. */
export interface LinuxProcess {
  readonly pid: number;
  readonly name: string;
  readonly parentPid: number;
  readonly group: number;
  /** The process that opened the session. Its number is given to nobody else while one of the session is left. */
  readonly session: number;
  /** The group that has the terminal now; -1 without a terminal. */
  readonly foreground: number;
  /** In ticks since the computer started. */
  readonly startedAt: number;
  /** Ended, and only its parent has not taken note of it. */
  readonly ended: boolean;
}

/** The kernel gives every time in `/proc` in hundredths of a second. */
const TICK_MS = 10;

/** The name stands in brackets and may hold brackets and blanks itself. */
export function parseStat(stat: string): LinuxProcess | null {
  const [open, close] = [stat.indexOf('('), stat.lastIndexOf(')')];
  const [state = '', ...rest] = stat.slice(close + 2).split(' ');
  const [parentPid, group, session, , foreground] = rest.map(Number);
  const [pid, startedAt] = [Number(stat.slice(0, open)), Number(rest[18])];
  if (open < 1 || close < open || parentPid === undefined || group === undefined || session === undefined || foreground === undefined || !Number.isInteger(pid) || !Number.isInteger(startedAt)) {
    return null;
  }
  return { pid, name: stat.slice(open + 1, close), parentPid, group, session, foreground, startedAt, ended: state === 'Z' || state === 'X' };
}

/** Null for a process that is gone, and on a system without `/proc`. */
export function readProcess(pid: number): LinuxProcess | null {
  try {
    return parseStat(readFileSync(`/proc/${pid}/stat`, 'utf8'));
  } catch {
    return null;
  }
}

/** Every process that runs; null where there is no list. */
export function listProcesses(): LinuxProcess[] | null {
  try {
    return readdirSync('/proc').flatMap((name) => (/^\d+$/.test(name) ? (readProcess(Number(name)) ?? []) : [])).filter(({ ended }) => !ended);
  } catch {
    return null;
  }
}

/** Since the epoch, for processes that are compared with each other. */
export function createdAt(process: LinuxProcess): number {
  const started = /^btime (\d+)$/m.exec(readFileSync('/proc/stat', 'utf8'))?.[1];
  return Number(started ?? 0) * 1_000 + process.startedAt * TICK_MS;
}

/** Another program has the terminal than its shell. A shell gives each command a group of its own, and takes the terminal back after it. */
export function hasForegroundProgram(shell: number): boolean {
  const process = readProcess(shell);
  return process !== null && process.foreground > 0 && process.foreground !== process.group;
}

/**
 * What belongs to one process: what it started, over every level, and all that is in a session one of them opened. The
 * session also holds what has lost its parent (`nohup`, `disown`), which nothing else ties to the shell any more. A
 * program that opened a session of its own and lost its parent cannot be told from a stranger: it is not in here.
 */
export class LinuxFamily {
  /** When each one found so far started: the number alone may be somebody else's later. */
  private readonly known = new Map<number, number>();
  private readonly sessions = new Set<number>();

  constructor(private readonly root: number) {}

  /** Those of it that run now, the root first. */
  among(all: readonly LinuxProcess[]): LinuxProcess[] {
    const numbers = new Map(all.map((process) => [process.pid, process]));
    if (this.known.size === 0) {
      const root = numbers.get(this.root);
      // A shell that is gone already leaves its session behind.
      if (root === undefined) {
        this.sessions.add(this.root);
      } else {
        this.add(root);
      }
    }
    const found = all.filter((process) => this.known.get(process.pid) === process.startedAt);
    const members = new Set(found);
    for (let grown = true; grown; ) {
      const more = all.filter((process) => !members.has(process) && this.holds(process, numbers, members));
      more.forEach((process) => (this.add(process), members.add(process)));
      found.push(...more);
      grown = more.length > 0;
    }
    return found;
  }

  private add(process: LinuxProcess): void {
    this.known.set(process.pid, process.startedAt);
    if (process.session === process.pid) {
      this.sessions.add(process.pid);
    }
  }

  private holds(process: LinuxProcess, numbers: ReadonlyMap<number, LinuxProcess>, members: ReadonlySet<LinuxProcess>): boolean {
    const parent = numbers.get(process.parentPid);
    if (parent !== undefined && members.has(parent) && process.startedAt >= parent.startedAt) {
      return true;
    }
    const opener = numbers.get(process.session);
    return this.sessions.has(process.session) && (opener === undefined || members.has(opener));
  }
}
