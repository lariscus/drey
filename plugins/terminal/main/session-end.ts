import type { CommandRuns } from './command-runs';
import type { SessionRegistry } from './session-registry';
import type { TerminalHost } from './terminal-service';

export interface SessionEndDeps {
  readonly host: Pick<TerminalHost, 'kill'>;
  readonly registry: Pick<SessionRegistry, 'pidOf'>;
  readonly runs: Pick<CommandRuns, 'isLive' | 'stop'>;
  /**
   * Ends a process and everything it started (`killProcessTree`), on Windows, where closing the console leaves a
   * window opened from the shell running. Absent elsewhere: there the hangup of the PTY reaches the shell's jobs,
   * and a killed shell could not pass it on.
   */
  readonly endTree?: (pid: number) => Promise<void>;
}

/** Ends a session on the owner's word, with everything it started: the family of processes first, then its PTY. */
export class SessionEnd {
  private readonly ending = new Map<string, Promise<void>>();

  constructor(private readonly deps: SessionEndDeps) {}

  /** Resolves once the family was ended, or could not be in time, and the PTY was told to end. */
  end(sessionId: string): Promise<void> {
    const ending = this.ending.get(sessionId) ?? this.endOnce(sessionId).finally(() => this.ending.delete(sessionId));
    this.ending.set(sessionId, ending);
    return ending;
  }

  private async endOnce(sessionId: string): Promise<void> {
    if (this.deps.runs.isLive(sessionId)) {
      await this.deps.runs.stop(sessionId);
      return;
    }
    const pid = this.deps.registry.pidOf(sessionId);
    try {
      if (pid !== null) {
        await this.deps.endTree?.(pid);
      }
    } finally {
      this.deps.host.kill(sessionId);
    }
  }

  /** Ends a session nobody was asked about: the shell and what runs on its console. A command run always ends whole. */
  async hangUp(sessionId: string): Promise<void> {
    if (this.deps.runs.isLive(sessionId)) {
      await this.deps.runs.stop(sessionId);
      return;
    }
    this.deps.host.kill(sessionId);
  }
}
