import type {
  HostBusyValue,
  HostFailureReason,
  HostCommand,
  HostNotice,
  HostSpawnRequest,
  HostSpawnValue,
} from './pty-host/host-messages';
import { isHostNotice } from './pty-host/host-messages';

/** One running PTY host process, as the launcher hands it over. */
export interface HostConnection {
  /** The host's process id once it has started; undefined before (and in fakes that have none). */
  readonly pid?: number | undefined;
  postMessage(message: HostCommand): void;
  onMessage(listener: (message: unknown) => void): void;
  onExit(listener: (code: number) => void): void;
  kill(): void;
}

export interface HostLauncher {
  start(): HostConnection;
}

export interface HostEvents {
  data(sessionId: string, chunk: string): void;
  exit(sessionId: string, exitCode: number, signal?: number): void;
}

/** The host answered a request with an error; `reason` when it knows the cause (D-181). */
export class HostRequestError extends Error {
  constructor(
    message: string,
    readonly reason?: HostFailureReason,
  ) {
    super(message);
    this.name = 'HostRequestError';
  }
}

/** The host is gone: it stopped under a request, or crashed too often to be started again. */
export class HostStoppedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HostStoppedError';
  }
}

/** The exit code a session reports when the host it ran in died. */
export const HOST_CRASH_EXIT_CODE = -1;
/** How often a crashed host is started again; after that, spawns fail. */
const MAX_RESTARTS = 1;
const SHUTDOWN_GRACE_MS = 4_000;

type SpawnRequest = Omit<HostSpawnRequest, 'type' | 'reqId'>;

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

export interface PtyHostClientOptions {
  readonly log?: (message: string) => void;
  /**
   * Ends a process and everything below it before it returns (`killProcessTreeNow`). Given, `dispose` ends the
   * host's whole tree with it, so no shell or console host depends on the host's own shutdown finishing before
   * Electron ends it (D-335).
   */
  readonly endTreeNow?: (pid: number) => void;
  /** Told of every shell the host started (the e2e suite's shell record, `shell-record.ts`). */
  readonly onSpawned?: ((shell: SpawnedShell) => void) | undefined;
  /** Told when the host reports a shell's exit (not when the host itself died: its shells may outlive it, D-334). */
  readonly onShellExited?: ((sessionId: string) => void) | undefined;
  /** Told of the shells a crashed host held, before their sessions are reported as ended (`LostShells`). */
  readonly onShellsLost?: ((shells: readonly SpawnedShell[]) => void) | undefined;
}

interface Pending {
  resolve(value: HostSpawnValue | HostBusyValue): void;
  reject(error: Error): void;
}

/**
 * Main's side of the PTY host (ADR-0122): starts the host on the first
 * spawn, matches replies to requests, and turns a host crash into an exit
 * event for every session it held. A crashed host is started again once,
 * on the next spawn; a second crash leaves the terminal off until Drey
 * restarts.
 */
export class PtyHostClient {
  private connection: HostConnection | null = null;
  private readonly pending = new Map<number, Pending>();
  private readonly live = new Map<string, SpawnedShell>();
  /** The shells being started; true once one was ended before the host answered. */
  private readonly starting = new Map<string, boolean>();
  private nextReqId = 1;
  private hostStartedAt: number | undefined;
  private crashes = 0;
  private stopping = false;
  private readonly log: (message: string) => void;

  constructor(
    private readonly launcher: HostLauncher,
    private readonly events: HostEvents,
    private readonly options: PtyHostClientOptions = {},
  ) {
    this.log = options.log ?? (() => undefined);
  }

  async spawn(request: SpawnRequest): Promise<HostSpawnValue & Pick<SpawnedShell, 'hostPid'>> {
    const requestedAt = Date.now();
    this.starting.set(request.sessionId, false);
    let value: HostSpawnValue;
    let ended = false;
    try {
      value = (await this.request({ type: 'spawn', ...request })) as HostSpawnValue;
    } finally {
      ended = this.starting.get(request.sessionId) === true;
      this.starting.delete(request.sessionId);
    }
    const shell: SpawnedShell = {
      sessionId: request.sessionId,
      pid: value.pid,
      hostPid: this.connection?.pid,
      file: request.file,
      requestedAt,
      hostStartedAt: this.connection === null ? undefined : this.hostStartedAt,
    };
    this.live.set(request.sessionId, shell);
    this.options.onSpawned?.(shell);
    if (ended) {
      this.kill(request.sessionId);
    }
    return { ...value, hostPid: shell.hostPid };
  }

  async busy(sessionId: string): Promise<boolean> {
    if (!this.live.has(sessionId) || this.connection === null) {
      return false;
    }
    const value = await this.request({ type: 'busy', sessionId });
    return (value as HostBusyValue).busy;
  }

  write(sessionId: string, data: string): void {
    this.post(sessionId, { type: 'write', sessionId, data });
  }

  resize(sessionId: string, cols: number, rows: number): void {
    this.post(sessionId, { type: 'resize', sessionId, cols, rows });
  }

  ack(sessionId: string, bytes: number): void {
    this.post(sessionId, { type: 'ack', sessionId, bytes });
  }

  /** Ends a shell; one still starting ends as soon as the host has it. */
  kill(sessionId: string): void {
    if (this.starting.has(sessionId)) {
      this.starting.set(sessionId, true);
      return;
    }
    this.post(sessionId, { type: 'kill', sessionId });
  }

  get running(): boolean {
    return this.connection !== null;
  }

  /**
   * Drey quits, or the plugin's start failed. Switching the plugin off does not come here: its main part runs until
   * the next start. The host is told to end its shells and exit. Nobody waits for that, and Electron ends the host
   * once main is gone, so a shell that was not ended by then would outlive Drey with its console host (D-335). With `endTreeNow` (Windows) the host's
   * whole tree is therefore ended here, and waited for.
   */
  dispose(): void {
    if (this.stopping) {
      return;
    }
    this.stopping = true;
    const connection = this.connection;
    if (connection === null) {
      return;
    }
    connection.postMessage({ type: 'shutdown' });
    const pid = connection.pid;
    if (this.options.endTreeNow !== undefined && pid !== undefined) {
      this.options.endTreeNow(pid);
      return;
    }
    // The host waits for its shells' exits (at most 3 s); past that it is ended.
    setTimeout(() => connection.kill(), SHUTDOWN_GRACE_MS).unref();
  }

  private post(sessionId: string, command: HostCommand): void {
    if (this.connection !== null && this.live.has(sessionId)) {
      this.connection.postMessage(command);
    }
  }

  private request(
    command: Omit<HostSpawnRequest, 'reqId'> | { type: 'busy'; sessionId: string },
  ): Promise<HostSpawnValue | HostBusyValue> {
    const connection = this.ensureHost();
    const reqId = this.nextReqId++;
    return new Promise((resolve, reject) => {
      this.pending.set(reqId, { resolve, reject });
      connection.postMessage({ ...command, reqId } as HostCommand);
    });
  }

  private ensureHost(): HostConnection {
    if (this.connection !== null) {
      return this.connection;
    }
    if (this.stopping) {
      throw new Error('Drey is quitting');
    }
    if (this.crashes > MAX_RESTARTS) {
      throw new HostStoppedError('The terminal host stopped unexpectedly twice; restart Drey to use the terminal again');
    }
    this.hostStartedAt = Date.now();
    const connection = this.launcher.start();
    connection.onMessage((message) => {
      if (isHostNotice(message)) {
        this.receive(message);
      }
    });
    connection.onExit((code) => this.hostExited(connection, code));
    this.connection = connection;
    return connection;
  }

  private receive(notice: HostNotice): void {
    switch (notice.type) {
      case 'reply': {
        const pending = this.pending.get(notice.reqId);
        this.pending.delete(notice.reqId);
        if (notice.ok) {
          pending?.resolve(notice.value);
        } else {
          pending?.reject(new HostRequestError(notice.error, notice.reason));
        }
        return;
      }
      case 'data':
        if (this.live.has(notice.sessionId)) {
          this.events.data(notice.sessionId, notice.chunk);
        }
        return;
      case 'exit':
        if (this.live.delete(notice.sessionId)) {
          this.options.onShellExited?.(notice.sessionId);
          this.events.exit(notice.sessionId, notice.exitCode, notice.signal);
        }
        return;
    }
  }

  private hostExited(connection: HostConnection, code: number): void {
    if (this.connection !== connection) {
      return;
    }
    this.connection = null;
    if (!this.stopping) {
      this.crashes += 1;
      this.log(`terminal: the PTY host exited unexpectedly (code ${code})`);
    }
    for (const pending of this.pending.values()) {
      pending.reject(new HostStoppedError('The terminal host stopped'));
    }
    this.pending.clear();
    const lost = [...this.live.values()];
    this.live.clear();
    if (lost.length > 0) {
      this.options.onShellsLost?.(lost);
    }
    for (const { sessionId } of lost) {
      this.events.exit(sessionId, HOST_CRASH_EXIT_CODE);
    }
  }
}
