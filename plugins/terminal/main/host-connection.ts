import type { HostCommand } from './pty-host/host-messages';
import type { FoundTerminals } from './service-host/wire';

/** One running PTY host process, as the launcher hands it over. */
export interface HostConnection {
  /** The host's process id once it has started; undefined before (and in fakes that have none). */
  readonly pid?: number | undefined;
  postMessage(message: HostCommand): void;
  onMessage(listener: (message: unknown) => void): void;
  onExit(listener: (code: number) => void): void;
  /** Ends it; of one that outlives Drey only the connection. */
  kill(): void;
  /** Only for a host that goes on without this Drey. */
  readonly outliving?: OutlivingHost;
}

/** What a host that outlives Drey has beside a connection. */
export interface OutlivingHost {
  readonly startedAt: number;
  /** The terminals of this Drey it ran already. */
  readonly found: FoundTerminals;
  /** Keeps this beside the terminals, for the Drey that finds them. */
  remember(state: unknown): void;
}

export interface HostLauncher {
  start(): Promise<HostConnection>;
  /** A host that runs from before this Drey. */
  find?(): Promise<HostConnection | null>;
}

/** A shell the host started, as `onSpawned` reports it. */
export interface SpawnedShell {
  readonly sessionId: string;
  readonly pid: number;
  /** The host's pid, the shell's parent; undefined when the connection has none. */
  readonly hostPid: number | undefined;
  readonly file: string;
  /**
   * `Date.now()` just before the spawn was asked for, and when the host was started (just before its fork): the
   * shell and its console host were created after both and before the answer, which is what lets a later start
   * prove a process is this shell by its creation time (D-334). Undefined without a host.
   */
  readonly requestedAt: number;
  readonly hostStartedAt: number | undefined;
}
