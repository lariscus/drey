import type { ResolvedProfile } from './profiles/resolved-profile';
import type { SessionRegistry } from './session-registry';
import { HostRequestError, HostStoppedError } from './pty-host-client';
import { resolveStartFolder, StartFolderError, type StartFolderFs, nodeStartFolderFs } from './start-folder';
import type {
  AckPayload,
  BusyResult,
  ResizePayload,
  SessionPayload,
  SpawnFailure,
  SpawnFailureReason,
  SpawnPayload,
  SpawnResult,
  TerminalEventMap,
  TerminalEventName,
  TerminalProfile,
  WritePayload,
} from '../shared/protocol';
import { TerminalProtocolError } from '../shared/protocol';

/** What the service needs of the PTY host — `PtyHostClient` is it. */
export interface TerminalHost {
  spawn(request: {
    sessionId: string;
    file: string;
    args: readonly string[];
    cwd: string;
    env: Readonly<Record<string, string>>;
    cols: number;
    rows: number;
  }): Promise<{ pid: number; title: string; /** The process that started the shell. */ hostPid?: number | undefined }>;
  busy(sessionId: string): Promise<boolean>;
  write(sessionId: string, data: string): void;
  resize(sessionId: string, cols: number, rows: number): void;
  ack(sessionId: string, bytes: number): void;
  kill(sessionId: string): void;
}

export interface TerminalServiceDeps {
  readonly host: TerminalHost;
  readonly registry: SessionRegistry;
  /** Every profile, the default first (`ProfileCatalog.list`). */
  readonly profiles: () => Promise<readonly ResolvedProfile[]>;
  /** Detects the profiles again (`ProfileCatalog.refresh`). */
  readonly refreshProfiles?: () => Promise<readonly ResolvedProfile[]>;
  /** The folders a terminal may start in: every open vault and the home folder. */
  readonly roots: () => Promise<readonly string[]>;
  readonly environment: () => Readonly<Record<string, string>>;
  /** Pushes an event to one window, the one a session belongs to. */
  readonly emit: <E extends TerminalEventName>(windowId: number, event: E, data: TerminalEventMap[E]) => void;
  readonly newSessionId: () => string;
  readonly fs?: StartFolderFs;
  /** The Windows build of the ConPTY the host uses; undefined off Windows. */
  readonly conptyBuild?: () => number | undefined;
  /** req-988: the command runs, asked first for a session's output and exit. */
  readonly runs?: {
    data(sessionId: string, chunk: string): boolean;
    exit(sessionId: string, exitCode: number): void;
  };
  /** The terminals of the workspaces not in front (`KeptTerminals`): their output and exit go nowhere yet. */
  readonly kept?: {
    data(sessionId: string, chunk: string): boolean;
    acked(sessionId: string, bytes: number): void;
    exit(sessionId: string, exitCode: number): boolean;
  };
  /** Ends a session with everything it started (`SessionEnd`). */
  readonly end: (sessionId: string) => Promise<void>;
}

/**
 * The terminal plugin's main-side logic behind the invoke methods
 * (req-601a, ADR-0122). It resolves a profile id to what runs, checks the
 * start folder, scrubs the environment and keeps each session tied to the
 * window that started it; the PTY host does the rest.
 */
export class TerminalService {
  constructor(private readonly deps: TerminalServiceDeps) {}

  async profiles(): Promise<readonly TerminalProfile[]> {
    return (await this.deps.profiles()).map((entry) => entry.profile);
  }

  /** *Refresh profiles*: detection runs again. */
  async refresh(): Promise<readonly TerminalProfile[]> {
    const fresh = this.deps.refreshProfiles !== undefined ? await this.deps.refreshProfiles() : await this.deps.profiles();
    return fresh.map((entry) => entry.profile);
  }

  /**
   * The plugin is off by default (`defaultEnabled: false`, SDK 1.102), so a
   * running main means the owner switched it on; req-601a's interim
   * `allowSpawn` gate is gone (ADR-0122 §7).
   */
  async spawn(payload: SpawnPayload, ownerId: number): Promise<SpawnResult | SpawnFailure> {
    try {
      return await this.start(payload, ownerId);
    } catch (error) {
      const failed = spawnFailureReason(error);
      if (failed === null) {
        throw error;
      }
      return { failed, detail: error instanceof Error ? error.message : String(error) };
    }
  }

  private async start(payload: SpawnPayload, ownerId: number): Promise<SpawnResult> {
    const page = this.deps.registry.pageOf(ownerId);
    const resolved = (await this.deps.profiles()).find((entry) => entry.profile.id === payload.profileId);
    if (resolved === undefined) {
      throw new UnknownProfileError(payload.profileId);
    }
    // An own profile's home or fixed folder comes from the device config (trusted like the profile);
    // otherwise the pane's folder must lie inside a vault or the home folder.
    const fsApi = this.deps.fs ?? nodeStartFolderFs;
    const cwd =
      resolved.cwd !== undefined
        ? await resolveStartFolder(resolved.cwd, [resolved.cwd], fsApi)
        : await resolveStartFolder(payload.cwd, await this.deps.roots(), fsApi);
    if (this.deps.registry.pageOf(ownerId) !== page) {
      throw new TerminalProtocolError('terminal.spawn: the window that asked is gone');
    }
    const sessionId = this.deps.newSessionId();
    this.deps.registry.add(sessionId, ownerId, resolved.profile.id);
    try {
      const started = await this.deps.host.spawn({
        sessionId,
        file: resolved.file,
        args: resolved.args,
        cwd,
        env: { ...this.deps.environment(), ...(resolved.env ?? {}) },
        cols: payload.cols,
        rows: payload.rows,
      });
      this.deps.registry.started(sessionId, started.pid);
      const conptyBuild = this.deps.conptyBuild?.();
      return { sessionId, title: started.title, pid: started.pid, ...(conptyBuild !== undefined ? { conptyBuild } : {}) };
    } catch (error) {
      this.deps.registry.remove(sessionId);
      throw error;
    }
  }

  write(payload: WritePayload, ownerId: number): void {
    if (this.live(payload.sessionId, ownerId)) {
      this.deps.host.write(payload.sessionId, payload.data);
    }
  }

  resize(payload: ResizePayload, ownerId: number): void {
    if (this.live(payload.sessionId, ownerId)) {
      this.deps.host.resize(payload.sessionId, payload.cols, payload.rows);
    }
  }

  ack(payload: AckPayload, ownerId: number): void {
    if (this.live(payload.sessionId, ownerId)) {
      this.deps.kept?.acked(payload.sessionId, payload.bytes);
      this.deps.host.ack(payload.sessionId, payload.bytes);
    }
  }

  /** Ends a session with everything it started, a command run the panel took over included. */
  async kill(payload: SessionPayload, ownerId: number): Promise<void> {
    if (this.live(payload.sessionId, ownerId)) {
      await this.deps.end(payload.sessionId);
    }
  }

  async busy(payload: SessionPayload, ownerId: number): Promise<BusyResult> {
    if (!this.live(payload.sessionId, ownerId)) {
      return { busy: false };
    }
    return { busy: await this.deps.host.busy(payload.sessionId) };
  }

  hostData(sessionId: string, chunk: string): void {
    if (this.deps.runs?.data(sessionId, chunk) === true || this.deps.kept?.data(sessionId, chunk) === true) {
      return;
    }
    const owner = this.deps.registry.ownerOf(sessionId);
    const seq = this.deps.registry.nextSeq(sessionId);
    if (owner !== null && seq !== null) {
      this.deps.emit(owner, 'data', { sessionId, chunk, seq });
    }
  }

  hostExit(sessionId: string, exitCode: number, signal?: number): void {
    this.deps.runs?.exit(sessionId, exitCode);
    const owner = this.deps.registry.ownerOf(sessionId);
    const unseen = this.deps.kept?.exit(sessionId, exitCode) === true;
    if (this.deps.registry.remove(sessionId) && owner !== null && !unseen) {
      this.deps.emit(owner, 'exit', { sessionId, exitCode, ...(signal !== undefined ? { signal } : {}) });
    }
  }

  /**
   * Whether a call reaches a live session. One that has ended is a quiet
   * no-op (a late ack or keystroke races every exit); one that another
   * window started is refused.
   */
  private live(sessionId: string, ownerId: number): boolean {
    if (!this.deps.registry.has(sessionId)) {
      return false;
    }
    if (!this.deps.registry.isOwnedBy(sessionId, ownerId)) {
      throw new TerminalProtocolError('terminal: the session belongs to another window');
    }
    return true;
  }
}

/** The pane's profile is no longer offered (removed, or not found on this machine any more). */
export class UnknownProfileError extends Error {
  constructor(profileId: string) {
    super(`terminal.spawn: unknown profile "${profileId}"`);
    this.name = 'UnknownProfileError';
  }
}

/** The reason the pane names for a failed spawn (D-181); null for a cause it cannot name. */
export function spawnFailureReason(error: unknown): SpawnFailureReason | null {
  if (error instanceof StartFolderError) {
    return error.kind === 'missing' ? 'folder_missing' : 'folder_outside';
  }
  if (error instanceof UnknownProfileError) {
    return 'shell';
  }
  if (error instanceof HostRequestError) {
    return error.reason ?? null;
  }
  return error instanceof HostStoppedError ? 'host' : null;
}
