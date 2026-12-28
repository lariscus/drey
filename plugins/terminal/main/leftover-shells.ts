/**
 * The proof that a process is a shell a Drey left behind (D-335, D-334), shared by the e2e suite's sweep
 * (`e2e/fixtures/shell-sweep.ts`) and the plugin's own sweep at the next start (`start-sweep.ts`, `leftover-plan.ts`).
 *
 * A shell's working directory and environment cannot be read from outside it on Windows, and the owner runs
 * PowerShell of his own, so a shell is never ended for being a shell with a dead parent. Every shell a Drey starts is
 * one record line: pid, its host's pid, the program, the times. A process is a leftover only when it is provably one
 * of those: a child of the recorded host, that host gone, created within the recorded window, and either the recorded
 * shell itself or a console host. `classifyLeftover` decides, pure, under one of two rule sets: the suite's (a window
 * around the answer, as since D-335) and the app's (`APP_RULES`: the window from the request to the answer, after the
 * host's own start; a line without those times is never matched).
 */

export interface RecordedShell {
  readonly pid: number;
  readonly hostPid: number;
  readonly file: string;
  /** `Date.now()` when the spawn was answered; the process was created shortly before. */
  readonly startedAt: number;
  /** `Date.now()` just before the spawn was asked for: the shell was created after it. */
  readonly requestedAt?: number;
  /** `Date.now()` just before the host was forked: every child of the host was created after it. */
  readonly hostStartedAt?: number;
  /** The machine's boot time (`Date.now() - uptime`) and host name when the line was written (the app record). */
  readonly boot?: number;
  readonly machine?: string;
}

export interface ProcessInfo {
  readonly pid: number;
  readonly parentPid: number;
  readonly name: string;
  /** Creation time, ms since the epoch. */
  readonly createdAt: number;
}

export type LeftoverVerdict =
  | { readonly kind: 'ours'; readonly what: 'shell' | 'console host' }
  | { readonly kind: 'foreign'; readonly reason: string };

export interface LeftoverRules {
  /** How far before the window's start and after its end a creation time may lie (clock granularity, load). */
  readonly slackBeforeMs: number;
  readonly slackAfterMs: number;
  /** The window runs from the request (and the host's start) to the answer; a line without those is never matched. */
  readonly strict: boolean;
}

/** The e2e suite's rules since D-335: a minute before to 5 s after the answer. */
export const SUITE_RULES: LeftoverRules = { slackBeforeMs: 60_000, slackAfterMs: 5_000, strict: false };
/** The app's rules (D-334): created between the request and the answer, give or take a second. */
export const APP_RULES: LeftoverRules = { slackBeforeMs: 1_000, slackAfterMs: 1_000, strict: true };

function exeName(file: string): string {
  const base = (file.split(/[\\/]/).pop() ?? file).toLowerCase();
  return base.endsWith('.exe') ? base : `${base}.exe`;
}

/** When the recorded shell (and a console host started for it) can have been created; null when unprovable. */
export function creationWindow(shell: RecordedShell, rules: LeftoverRules): { readonly from: number; readonly to: number } | null {
  if (!rules.strict) {
    return { from: shell.startedAt - rules.slackBeforeMs, to: shell.startedAt + rules.slackAfterMs };
  }
  if (shell.requestedAt === undefined || shell.hostStartedAt === undefined) {
    return null;
  }
  return { from: Math.max(shell.requestedAt, shell.hostStartedAt) - rules.slackBeforeMs, to: shell.startedAt + rules.slackAfterMs };
}

/** Whether `proc` is the recorded shell or a console host started with it, left by a launch whose host is gone. */
export function classifyLeftover(shell: RecordedShell, proc: ProcessInfo, hostAlive: boolean, rules: LeftoverRules = SUITE_RULES): LeftoverVerdict {
  if (hostAlive) {
    return { kind: 'foreign', reason: `its host ${shell.hostPid} still runs (a live launch)` };
  }
  if (proc.parentPid !== shell.hostPid) {
    return { kind: 'foreign', reason: `parent ${proc.parentPid} is not the recorded host ${shell.hostPid}` };
  }
  const window = creationWindow(shell, rules);
  if (window === null) {
    return { kind: 'foreign', reason: 'the record has no request or host start time' };
  }
  if (proc.createdAt < window.from || proc.createdAt > window.to) {
    return { kind: 'foreign', reason: 'created before or after the recorded shell (a reused pid)' };
  }
  if (proc.pid === shell.pid && proc.name.toLowerCase() === exeName(shell.file)) {
    return { kind: 'ours', what: 'shell' };
  }
  if (proc.pid !== shell.pid && proc.name.toLowerCase() === 'conhost.exe') {
    return { kind: 'ours', what: 'console host' };
  }
  return { kind: 'foreign', reason: `${proc.name} ${proc.pid} is neither the recorded shell nor a console host` };
}

const positive = (n: unknown): n is number => Number.isInteger(n) && (n as number) > 0;

/** One record's lines; a malformed, torn or empty line is dropped, a malformed optional field too. */
export function parseRecord(text: string): RecordedShell[] {
  const shells: RecordedShell[] = [];
  for (const line of text.split(/\r?\n/)) {
    try {
      const v = JSON.parse(line) as Partial<Record<keyof RecordedShell, unknown>>;
      if (positive(v.pid) && positive(v.hostPid) && positive(v.startedAt) && typeof v.file === 'string') {
        shells.push({
          pid: v.pid,
          hostPid: v.hostPid,
          file: v.file,
          startedAt: v.startedAt,
          ...(positive(v.requestedAt) ? { requestedAt: v.requestedAt } : {}),
          ...(positive(v.hostStartedAt) ? { hostStartedAt: v.hostStartedAt } : {}),
          ...(positive(v.boot) ? { boot: v.boot } : {}),
          ...(typeof v.machine === 'string' ? { machine: v.machine } : {}),
        });
      }
    } catch {
      // an empty or torn line
    }
  }
  return shells;
}

/** The hosts worth a process query: those with a recorded shell whose pid still runs. */
export function hostsToQuery(shells: readonly RecordedShell[], alive: (pid: number) => boolean): number[] {
  return [...new Set(shells.filter((s) => alive(s.pid)).map((s) => s.hostPid))];
}

export interface ChildJudgement {
  /** The children proven to be a recorded shell or a console host. */
  readonly toEnd: ReadonlyArray<{ readonly proc: ProcessInfo; readonly what: 'shell' | 'console host' }>;
  readonly skipped: string[];
}

/** Judges the live children of one recorded host against that host's recorded shells. */
export function judgeChildren(
  shells: readonly RecordedShell[],
  hostPid: number,
  hostAlive: boolean,
  children: readonly ProcessInfo[],
  rules: LeftoverRules = SUITE_RULES,
): ChildJudgement {
  const own = shells.filter((s) => s.hostPid === hostPid);
  const toEnd: Array<{ proc: ProcessInfo; what: 'shell' | 'console host' }> = [];
  const skipped: string[] = [];
  for (const proc of children) {
    const verdicts = own.map((shell) => classifyLeftover(shell, proc, hostAlive, rules));
    const ours = verdicts.find((v): v is Extract<LeftoverVerdict, { kind: 'ours' }> => v.kind === 'ours');
    if (ours === undefined) {
      const reason = verdicts.map((v) => (v.kind === 'foreign' ? v.reason : '')).find((r) => r !== '') ?? 'no record';
      skipped.push(`${proc.name} ${proc.pid}: ${reason}`);
    } else {
      toEnd.push({ proc, what: ours.what });
    }
  }
  return { toEnd, skipped };
}

export interface ShellSweepPorts {
  alive(pid: number): boolean;
  /** The live processes whose parent is one of `parents` (by pid; the parents themselves may be gone). */
  childrenOf(parents: readonly number[]): ProcessInfo[];
  /** Ends exactly this process and its children; false also when its number is another program's by now. */
  endTree(proc: ProcessInfo): boolean;
}

export interface ShellSweepResult {
  readonly ended: string[];
  readonly skipped: string[];
}

/**
 * The e2e suite's sweep: ends what of `shells` is provably left over, each with its tree (every process under a
 * suite's shell is the suite's), under `SUITE_RULES`. Only a host with a recorded shell still alive costs a query.
 */
export function endRecordedShells(shells: readonly RecordedShell[], ports: ShellSweepPorts): ShellSweepResult {
  const ended: string[] = [];
  const skipped: string[] = [];
  for (const hostPid of hostsToQuery(shells, (pid) => ports.alive(pid))) {
    const judged = judgeChildren(shells, hostPid, ports.alive(hostPid), ports.childrenOf([hostPid]));
    skipped.push(...judged.skipped);
    for (const { proc, what } of judged.toEnd) {
      if (ports.endTree(proc)) {
        ended.push(`${what} ${proc.name} ${proc.pid}`);
      } else {
        skipped.push(`${proc.name} ${proc.pid}: could not be ended`);
      }
    }
  }
  return { ended, skipped };
}
