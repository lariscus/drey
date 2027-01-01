import { setTimeout as pause } from 'node:timers/promises';
import { LinuxFamily, listProcesses, readProcess, type LinuxProcess } from './linux-processes';

/** What a program has to put itself in order after the hangup: an editor keeps its file, a shell its history. */
const GRACE_MS = 1_000;
/** A killed process is gone at once, unless it waits for a disk. */
const KILLED_MS = 1_000;
const LOOK_MS = 20;

export interface LinuxEndPorts {
  readonly list: () => LinuxProcess[] | null;
  readonly signal: (process: LinuxProcess, signal: NodeJS.Signals) => void;
  readonly now: () => number;
}

const REAL: LinuxEndPorts = {
  list: listProcesses,
  signal: ({ pid, startedAt }, signal) => {
    // The list is a moment old, and the number may have a new owner.
    if (readProcess(pid)?.startedAt === startedAt) {
      process.kill(pid, signal);
    }
  },
  now: Date.now,
};

/**
 * Ends a process and all that belongs to it (`LinuxFamily`): the hangup a closed terminal gives, and for what stays after
 * that the kill. Each `yield` is a wait in milliseconds. Ends with why something may still run, null when nothing does.
 */
export function* endingOf(pid: number, graceMs: number, ports: LinuxEndPorts = REAL): Generator<number, string | null> {
  const family = new LinuxFamily(pid);
  const told = new Set<number>();
  const from = ports.now();
  for (;;) {
    const left = family.among(ports.list() ?? []);
    const over = ports.now() - from;
    if (left.length === 0) {
      return null;
    }
    if (over >= graceMs + KILLED_MS) {
      return `${left.map((process) => `${process.name} (${process.pid})`).join(', ')} did not end`;
    }
    for (const process of left) {
      if (over >= graceMs) {
        send(process, ['SIGKILL'], ports);
      } else if (!told.has(process.pid)) {
        told.add(process.pid);
        send(process, ['SIGHUP', 'SIGCONT'], ports); // a stopped one hears the hangup only when it goes on
      }
    }
    yield LOOK_MS;
  }
}

/** One of another user (`sudo`) does not listen to us; the end says that it is still there. */
function send(process: LinuxProcess, signals: readonly NodeJS.Signals[], ports: LinuxEndPorts): void {
  try {
    signals.forEach((signal) => ports.signal(process, signal));
  } catch {
    // Gone meanwhile, or not ours to end.
  }
}

export async function endLinuxFamily(pid: number): Promise<string | null> {
  const ending = endingOf(pid, GRACE_MS);
  for (let step = ending.next(); ; step = ending.next()) {
    if (step.done === true) {
      return step.value;
    }
    await pause(step.value);
  }
}

/** The same, waited for before it returns; the kill comes early enough for `timeoutMs`. */
export function endLinuxFamilyNow(pid: number, timeoutMs: number): string | null {
  const ending = endingOf(pid, Math.min(GRACE_MS, timeoutMs / 2));
  const clock = new Int32Array(new SharedArrayBuffer(4));
  for (let step = ending.next(); ; step = ending.next()) {
    if (step.done === true) {
      return step.value;
    }
    Atomics.wait(clock, 0, 0, step.value);
  }
}
