import type { CommandRuns } from './command-runs';
import type { ProcessInfo } from './leftover-shells';
import type { SessionRegistry } from './session-registry';
import type { TerminalHost } from './terminal-service';

export interface RunningProgramsDeps {
  readonly host: Pick<TerminalHost, 'busy'>;
  readonly registry: Pick<SessionRegistry, 'pidOf'>;
  readonly runs: Pick<CommandRuns, 'isLive'>;
  /**
   * These shells and what each started itself, or null when they could not be listed. Given on Windows, where ending a
   * terminal ends the windows opened from it too, and those are on no console. It takes a moment: for a question to
   * the owner, never for a poll.
   */
  readonly family?: (shells: readonly number[]) => Promise<readonly ProcessInfo[] | null>;
}

/** The console of a shell, not a program somebody started. */
const CONSOLE_HOSTS = new Set(['conhost.exe', 'openconsole.exe']);

/**
 * In how many terminals something runs that would end with them: what the questions before closing, leaving the
 * workspace and quitting count. The dot of a tab asks for less (`busy`), because it asks all the time.
 */
export class RunningPrograms {
  constructor(private readonly deps: RunningProgramsDeps) {}

  async count(sessions: readonly string[]): Promise<number> {
    const busy = await Promise.all(sessions.map((id) => this.isBusy(id)));
    const quiet = sessions.filter((_, at) => !busy[at]).flatMap((id) => this.deps.registry.pidOf(id) ?? []);
    return sessions.length - busy.filter((one) => !one).length + (await this.withPrograms(quiet));
  }

  /** Something runs on the terminal's console, or it is a command run (a pure cmdlet is no process of its own). */
  private isBusy(sessionId: string): boolean | Promise<boolean> {
    return this.deps.runs.isLive(sessionId) || this.deps.host.busy(sessionId).catch(() => false);
  }

  /** How many of these shells started something that still runs. When nobody can tell, all: asking costs less than lost work. */
  private async withPrograms(shells: readonly number[]): Promise<number> {
    if (this.deps.family === undefined || shells.length === 0) {
      return 0;
    }
    const found = await this.deps.family(shells);
    if (found === null) {
      return shells.length;
    }
    // One level is enough: what is further down hangs on a child, and that one counts already.
    return shells.filter((pid) => {
      const shell = found.find((one) => one.pid === pid);
      // Windows gives pids out again: a process older than the shell had another parent.
      return shell !== undefined && found.some((one) => one.parentPid === pid && one.createdAt >= shell.createdAt && !CONSOLE_HOSTS.has(one.name.toLowerCase()));
    }).length;
  }
}
