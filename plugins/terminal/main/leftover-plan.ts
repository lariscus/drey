import { APP_RULES, classifyLeftover, hostsToQuery, type ProcessInfo, type RecordedShell, type ShellSweepResult } from './leftover-shells';

/**
 * What the start sweep does with one dead host's leftovers (D-334), pure. On top of the shared proof
 * (`classifyLeftover` under `APP_RULES`):
 *
 * - A leftover shell is ended only when it has no child of its own other than a console host (children counted only
 *   when created after the shell: an older process naming its pid as parent belongs to an earlier owner of that pid).
 *   What the owner started from it (a server, a build, an editor with unsaved text) would die with it, so a shell with
 *   children is left running and its record kept.
 * - A console host under the dead host is ended only when every recorded shell whose window holds its creation was
 *   ended or is gone; one that may belong to a shell left running stays.
 * - Every end is of one exact pid, never a tree: a tree walk by parent pid can reach a stranger with a reused pid.
 */

export interface PlannedEnd {
  readonly proc: ProcessInfo;
  readonly what: 'shell' | 'console host';
}

export interface HostPlan {
  /** In order: each shell, then its own console hosts, then the host's console hosts. */
  readonly end: PlannedEnd[];
  /** Leftover shells left running for their children. */
  readonly kept: Array<{ readonly shell: ProcessInfo; readonly children: ProcessInfo[] }>;
  readonly skipped: string[];
}

const isConsoleHost = (proc: ProcessInfo): boolean => proc.name.toLowerCase() === 'conhost.exe';

function matchedShell(own: readonly RecordedShell[], proc: ProcessInfo): RecordedShell | undefined {
  return own.find((shell) => {
    const verdict = classifyLeftover(shell, proc, false, APP_RULES);
    return verdict.kind === 'ours' && verdict.what === 'shell';
  });
}

function shellsHolding(own: readonly RecordedShell[], conhost: ProcessInfo): RecordedShell[] {
  return own.filter((shell) => {
    const verdict = classifyLeftover(shell, conhost, false, APP_RULES);
    return verdict.kind === 'ours' && verdict.what === 'console host';
  });
}

/**
 * Plans one host. `procs` are the live children of the host and of its recorded shells, as one listing gave them;
 * `hostAlive` true plans nothing.
 */
export function planHost(shells: readonly RecordedShell[], hostPid: number, hostAlive: boolean, procs: readonly ProcessInfo[]): HostPlan {
  const plan: HostPlan = { end: [], kept: [], skipped: [] };
  if (hostAlive) {
    plan.skipped.push(`host ${hostPid} still runs (a live launch)`);
    return plan;
  }
  const own = shells.filter((s) => s.hostPid === hostPid);
  const hostChildren = procs.filter((p) => p.parentPid === hostPid);
  const keptRecords = new Set<RecordedShell>();
  for (const proc of hostChildren) {
    const record = matchedShell(own, proc);
    if (record === undefined) {
      continue;
    }
    const children = procs.filter((p) => p.parentPid === proc.pid && p.createdAt >= proc.createdAt);
    const others = children.filter((p) => !isConsoleHost(p));
    if (others.length > 0) {
      plan.kept.push({ shell: proc, children: others });
      keptRecords.add(record);
      continue;
    }
    plan.end.push({ proc, what: 'shell' });
    plan.end.push(...children.map((child) => ({ proc: child, what: 'console host' as const })));
  }
  for (const proc of hostChildren) {
    if (matchedShell(own, proc) !== undefined) {
      continue;
    }
    const holding = isConsoleHost(proc) ? shellsHolding(own, proc) : [];
    if (holding.length === 0) {
      plan.skipped.push(`${proc.name} ${proc.pid}: not a recorded shell or its console host`);
    } else if (holding.some((shell) => keptRecords.has(shell))) {
      plan.skipped.push(`${proc.name} ${proc.pid}: may be the console host of a shell left running`);
    } else {
      plan.end.push({ proc, what: 'console host' });
    }
  }
  return plan;
}

export interface AppSweepPorts {
  alive(pid: number): boolean;
  /** The live processes whose parent is one of `parents`. */
  childrenOf(parents: readonly number[]): Promise<ProcessInfo[]>;
  /** Ends exactly this process, not its children; false also when its number is another program's by now. */
  end(proc: ProcessInfo): Promise<boolean>;
}

export interface AppSweepResult extends ShellSweepResult {
  /** One line per leftover shell left running, with the programs started from it. */
  readonly kept: string[];
}

/** The start sweep over one dead Drey's record. Only a dead host with a recorded shell still alive costs a query. */
export async function sweepRecordedShells(shells: readonly RecordedShell[], ports: AppSweepPorts): Promise<AppSweepResult> {
  const result = { ended: [] as string[], skipped: [] as string[], kept: [] as string[] };
  for (const hostPid of hostsToQuery(shells, (pid) => ports.alive(pid))) {
    if (ports.alive(hostPid)) {
      result.skipped.push(`host ${hostPid} still runs (a live launch)`);
      continue;
    }
    const parents = [hostPid, ...shells.filter((s) => s.hostPid === hostPid && ports.alive(s.pid)).map((s) => s.pid)];
    const plan = planHost(shells, hostPid, false, await ports.childrenOf(parents));
    result.skipped.push(...plan.skipped);
    for (const { shell, children } of plan.kept) {
      result.kept.push(`${shell.name} ${shell.pid} (${children.map((c) => c.name).join(', ')})`);
    }
    for (const { proc, what } of plan.end) {
      if (await ports.end(proc)) {
        result.ended.push(`${what} ${proc.name} ${proc.pid}`);
      } else {
        result.skipped.push(`${proc.name} ${proc.pid}: could not be ended`);
      }
    }
  }
  return result;
}
