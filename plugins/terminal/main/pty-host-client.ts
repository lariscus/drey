import type {
  HostBusyValue,
  HostFailureReason,
  HostCommand,
  HostNotice,
  HostSpawnRequest,
  HostSpawnValue,
} from './pty-host/host-messages';
import type { HostConnection, HostLauncher, OutlivingHost, SpawnedShell } from './host-connection';
import { isHostNotice } from './pty-host/host-messages';
import type { FoundTerminals } from './service-host/wire';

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
  /** Told of the terminals a host ran already, before anything else comes from it. */
  readonly onFound?: ((found: FoundTerminals) => void) | undefined;
}

interface Pending {
  /** In the turn of the answer: output or an exit may follow in the same one. */
  readonly arrived?: ((value: HostSpawnValue) => void) | undefined;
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
  /** One start or search at a time: a terminal asked for meanwhile goes where the ones found are. */
  private opening: Promise<unknown> = Promise.resolve();
  private readonly pending = new Map<number, Pending>();
  private readonly live = new Map<string, SpawnedShell>();
  /** The shells being started; true once one was ended before the host answered. */
  private readonly starting = new Map<string, boolean>();
  private emptied: (() => void)[] = [];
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
    let hostPid: number | undefined;
    try {
      const value = await this.request({ type: 'spawn', ...request }, ({ pid }) => {
        hostPid = this.connection?.pid;
        this.entered({ sessionId: request.sessionId, pid, hostPid, file: request.file, requestedAt, hostStartedAt: this.hostStartedAt });
      });
      return { ...(value as HostSpawnValue), hostPid };
    } finally {
      this.starting.delete(request.sessionId);
      this.lookIfEmpty();
    }
  }

  private entered(shell: SpawnedShell): void {
    const ended = this.starting.get(shell.sessionId) === true;
    this.starting.delete(shell.sessionId);
    this.live.set(shell.sessionId, shell);
    this.options.onSpawned?.(shell);
    if (ended) {
      this.kill(shell.sessionId);
    }
  }

  /** Resolves once no shell runs or starts any more, or after `ms`. */
  empty(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, ms);
      this.emptied.push(() => {
        clearTimeout(timer);
        resolve();
      });
      this.lookIfEmpty();
    });
  }

  private lookIfEmpty(): void {
    if (this.live.size + this.starting.size === 0) {
      this.emptied.splice(0).forEach((tell) => tell());
    }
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

  /** The terminals go on without this Drey. */
  get outlives(): boolean {
    return this.connection?.outliving !== undefined;
  }

  /** Connects to a host that runs from before, if there is one. */
  async takeBack(): Promise<void> {
    await this.open(() => this.launcher.find?.() ?? Promise.resolve(null));
  }

  remember(state: unknown): void {
    this.connection?.outliving?.remember(state);
  }

  /**
   * Drey quits, or the plugin's start failed. Switching the plugin off does not come here: its main part runs until
   * the next start. The host is told to end its shells and exit. Nobody waits for that, and Electron ends the host
   * once main is gone, so a shell that was not ended by then would outlive Drey with its console host (D-335). With `endTreeNow` (Windows) the host's
   * whole tree is therefore ended here, and waited for. A host that outlives Drey is let go: Drey Service ends it.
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
    if (connection.outliving !== undefined) {
      connection.kill();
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

  private async request(
    command: Omit<HostSpawnRequest, 'reqId'> | { type: 'busy'; sessionId: string },
    arrived?: Pending['arrived'],
  ): Promise<HostSpawnValue | HostBusyValue> {
    const connection = this.connection ?? (await this.open(() => this.startHost()))!;
    const reqId = this.nextReqId++;
    return new Promise((resolve, reject) => {
      this.pending.set(reqId, { arrived, resolve, reject });
      connection.postMessage({ ...command, reqId } as HostCommand);
    });
  }

  private open(how: () => Promise<HostConnection | null>): Promise<HostConnection | null> {
    const opened = this.opening.then(async () => {
      if (this.connection !== null) {
        return this.connection;
      }
      if (this.stopping) {
        throw new Error('Drey is quitting');
      }
      const startedAt = Date.now();
      const connection = await how();
      if (this.stopping) {
        connection?.kill();
        throw new Error('Drey is quitting');
      }
      if (connection !== null) {
        this.join(connection, startedAt);
      }
      return connection;
    });
    this.opening = opened.catch(() => undefined);
    return opened;
  }

  private startHost(): Promise<HostConnection> {
    if (this.crashes > MAX_RESTARTS) {
      return Promise.reject(new HostStoppedError('The terminal host stopped unexpectedly twice; restart Drey to use the terminal again'));
    }
    return this.launcher.start();
  }

  private join(connection: HostConnection, startedAt: number): void {
    const { outliving } = connection;
    this.connection = connection;
    this.hostStartedAt = outliving?.startedAt ?? startedAt;
    if (outliving !== undefined) {
      this.found(connection, outliving);
    }
    connection.onMessage((message) => {
      if (isHostNotice(message)) {
        this.receive(message);
      }
    });
    connection.onExit((code) => this.hostExited(connection, code));
  }

  private found({ pid: hostPid }: HostConnection, { found }: OutlivingHost): void {
    for (const { sessionId, pid, file, requestedAt, exitCode } of found.sessions) {
      if (exitCode === undefined) {
        const shell: SpawnedShell = { sessionId, pid, hostPid, file, requestedAt, hostStartedAt: this.hostStartedAt };
        this.live.set(sessionId, shell);
        this.options.onSpawned?.(shell);
      }
    }
    this.options.onFound?.(found);
  }

  private receive(notice: HostNotice): void {
    switch (notice.type) {
      case 'reply': {
        const pending = this.pending.get(notice.reqId);
        this.pending.delete(notice.reqId);
        if (notice.ok) {
          pending?.arrived?.(notice.value as HostSpawnValue);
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
          this.lookIfEmpty();
        }
        return;
    }
  }

  private hostExited(connection: HostConnection, code: number): void {
    if (this.connection !== connection) {
      return;
    }
    this.connection = null;
    if (!this.stopping && code !== 0) {
      this.crashes += 1;
      this.log(`terminal: the PTY host exited unexpectedly (code ${code})`);
    }
    for (const pending of this.pending.values()) {
      pending.reject(new HostStoppedError('The terminal host stopped'));
    }
    this.pending.clear();
    const lost = [...this.live.values()];
    this.live.clear();
    // An ordered end took its shells along; those of a crash may run on.
    if (code === 0) {
      lost.forEach(({ sessionId }) => this.options.onShellExited?.(sessionId));
    } else if (lost.length > 0) {
      this.options.onShellsLost?.(lost);
    }
    for (const { sessionId } of lost) {
      this.events.exit(sessionId, code === 0 ? 0 : HOST_CRASH_EXIT_CODE);
    }
    this.lookIfEmpty();
  }
}
