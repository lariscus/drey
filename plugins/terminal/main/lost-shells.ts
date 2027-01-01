import { APP_RULES, judgeChildren, type ProcessInfo, type RecordedShell } from './leftover-shells';
import type { SpawnedShell } from './host-connection';

export interface LostShellPorts {
  alive(pid: number): boolean;
  /** Every process below these; none when the listing fails or takes longer. */
  below(parents: readonly number[], timeoutMs: number): readonly ProcessInfo[];
  /** Ends exactly these processes, in one call; gives up waiting after `timeoutMs`. */
  end(processes: readonly ProcessInfo[], timeoutMs: number): void;
}

export interface LostShellsDeps {
  readonly platform: NodeJS.Platform;
  /** Ends a shell with what it started (`killProcessTree`), for the systems without a proof later. */
  readonly endTree: (pid: number) => void;
  readonly ports: LostShellPorts;
  readonly now?: () => number;
}

/**
 * The processes below `roots`, the roots first. One counts as a child only when it is not older than its parent: an
 * older one names an earlier owner of that pid and is a stranger.
 */
export function withDescendants(roots: readonly ProcessInfo[], processes: readonly ProcessInfo[]): ProcessInfo[] {
  const found = new Map(roots.map((proc) => [proc.pid, proc]));
  for (const parent of found.values()) {
    for (const proc of processes) {
      if (proc.parentPid === parent.pid && proc.createdAt >= parent.createdAt && !found.has(proc.pid)) {
        found.set(proc.pid, proc);
      }
    }
  }
  return [...found.values()];
}

/**
 * The shells of a PTY host that crashed: nothing drives them any more, and the host that would end them at quit is
 * gone. None of them is meant to outlive Drey.
 *
 * On Windows they run on until Drey quits, so what the user started in one is not cut off by the crash. Then each one
 * is proven as the sweep at the next start proves it (parentage, creation time, program), and ended with what was
 * started from it, as every other shell at a quit. Each process is ended by its exact id, never by a walk through
 * parent ids alone. Elsewhere the crash closed their terminals and an orphan gets a new parent: nothing would prove
 * it later, so each shell's family is ended at the crash, while the pid is certain.
 */
export class LostShells {
  private readonly hosts = new Set<number>();

  constructor(private readonly deps: LostShellsDeps) {}

  lost(shells: readonly SpawnedShell[]): void {
    for (const { pid, hostPid } of shells) {
      if (this.deps.platform !== 'win32') {
        this.deps.endTree(pid);
      } else if (hostPid !== undefined) {
        this.hosts.add(hostPid);
      }
    }
  }

  /**
   * Drey quits: ends what still runs of `recorded`, for all hosts together no longer than until `deadline`. What is
   * not reached stays in the record for the next start. Without a crash this asks the system nothing.
   */
  endAll(recorded: readonly RecordedShell[], deadline: number): void {
    const { ports } = this.deps;
    const now = this.deps.now ?? Date.now;
    const lost = recorded.filter((shell) => this.hosts.has(shell.hostPid) && ports.alive(shell.pid));
    const hosts = [...new Set(lost.map((shell) => shell.hostPid))].filter((hostPid) => !ports.alive(hostPid));
    if (hosts.length === 0 || now() >= deadline) {
      return;
    }
    const processes = ports.below(hosts, deadline - now());
    const roots = hosts.flatMap((hostPid) => {
      const children = processes.filter((proc) => proc.parentPid === hostPid);
      return judgeChildren(lost, hostPid, false, children, APP_RULES).toEnd.map(({ proc }) => proc);
    });
    const left = deadline - now();
    if (roots.length > 0 && left > 0) {
      ports.end(withDescendants(roots, processes), left);
    }
  }
}
