/**
 * The lifecycle every side of a session reads (req-168, R12): the runner,
 * the service window and the clients name the session's state from the run
 * record with the same rule.
 */

/** The session kinds (R12): a ticket `run` — the only one since req-803 took `shape` out. */
export type SessionKind = 'run';

/**
 * The session's state (R12): `queued` — the record exists, no worker yet;
 * `held` — the owner holds the worker (a takeover, a dialog) and it stands
 * between turns; `running` — the worker is at work; `released` — the session
 * is over (done, stopped, failed, or out of the service's reach).
 */
export type SessionState = 'queued' | 'held' | 'running' | 'released';

/** What the state is read from: the run record's own fields. */
export interface SessionStateSource {
  readonly state: 'starting' | 'running' | 'stopping' | 'done' | 'stopped' | 'failed' | 'detached';
  readonly held?: boolean;
  readonly turn?: 'busy' | 'idle' | null;
}

/** The record's session state, one rule for the runner, the service window and the clients. */
export function sessionStateOf(run: SessionStateSource): SessionState {
  switch (run.state) {
    case 'starting':
      return 'queued';
    case 'running':
    case 'stopping':
      return run.held === true && run.turn !== 'busy' ? 'held' : 'running';
    default:
      return 'released';
  }
}
