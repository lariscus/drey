import { FlowControl } from './flow-control';
import type { HostCommand, HostFailureReason, HostNotice, HostRequest } from './host-messages';
import { OutputBatcher } from './output-batcher';
import { PtyModuleError, type PtyProcess, type PtySpawner } from './pty-port';

/** How long a host that is told to stop waits for the exits of its shells. */
export const SHELLS_END_MS = 3_000;

interface HostSession {
  readonly pty: PtyProcess;
  readonly batcher: OutputBatcher;
  readonly flow: FlowControl;
  exited: boolean;
}

/**
 * The PTY host's logic, free of the process it runs in (`host-entry.ts`
 * wires it to Electron's `parentPort`): one node-pty per session, its
 * output batched into frames and held back by watermark flow control.
 * Every frame and every exit goes to `send`; requests with a `reqId` get a
 * reply, the rest are fire-and-forget like keystrokes.
 */
export class HostCore {
  private readonly sessions = new Map<string, HostSession>();
  private emptyWaiters: Array<() => void> = [];

  constructor(
    private readonly spawner: PtySpawner,
    private readonly send: (notice: HostNotice) => void,
  ) {}

  handle(command: HostCommand): void {
    switch (command.type) {
      case 'spawn':
      case 'busy':
        void this.request(command);
        return;
      case 'write':
        this.live(command.sessionId)?.pty.write(command.data);
        return;
      case 'resize':
        this.live(command.sessionId)?.pty.resize(command.cols, command.rows);
        return;
      case 'ack':
        this.sessions.get(command.sessionId)?.flow.ack(command.bytes);
        return;
      case 'kill':
        this.kill(command.sessionId);
        return;
      case 'shutdown':
        // The entry point awaits `dispose()` itself before it exits.
        return;
    }
  }

  /**
   * Ends every shell (Drey quits, or the host is told to stop) and resolves
   * once each has reported its exit, or after `timeoutMs`. node-pty kills a
   * console's child processes asynchronously, so the host must not exit
   * before that has run, or a started server could outlive Drey.
   */
  dispose(timeoutMs = SHELLS_END_MS): Promise<void> {
    for (const id of [...this.sessions.keys()]) {
      this.kill(id);
    }
    if (this.sessions.size === 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const timer = setTimeout(done, timeoutMs);
      const waiter = (): void => {
        if (this.sessions.size === 0) {
          done();
        }
      };
      function done(): void {
        clearTimeout(timer);
        resolve();
      }
      this.emptyWaiters.push(waiter);
    });
  }

  get sessionCount(): number {
    return this.sessions.size;
  }

  private async request(command: HostRequest): Promise<void> {
    try {
      const value =
        command.type === 'spawn'
          ? this.spawn(command)
          : { busy: await this.busy(command.sessionId) };
      this.send({ type: 'reply', reqId: command.reqId, ok: true, value });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const reason = failureReason(error);
      this.send({ type: 'reply', reqId: command.reqId, ok: false, error: message, ...(reason !== undefined ? { reason } : {}) });
    }
  }

  private spawn(command: Extract<HostRequest, { type: 'spawn' }>): { pid: number; title: string } {
    if (this.sessions.has(command.sessionId)) {
      throw new Error(`session ${command.sessionId} exists already`);
    }
    const pty = this.spawner.spawn(command);
    const flow = new FlowControl({ pause: () => pty.pause(), resume: () => pty.resume() });
    const batcher = new OutputBatcher({
      flush: (chunk) => {
        flow.sent(chunk.length);
        this.send({ type: 'data', sessionId: command.sessionId, chunk });
      },
    });
    const session: HostSession = { pty, batcher, flow, exited: false };
    this.sessions.set(command.sessionId, session);
    pty.onData((data) => batcher.push(data));
    pty.onExit(({ exitCode, signal }) => {
      session.exited = true;
      batcher.flush();
      this.sessions.delete(command.sessionId);
      this.send({
        type: 'exit',
        sessionId: command.sessionId,
        exitCode,
        ...(signal !== undefined && signal !== 0 ? { signal } : {}),
      });
      if (this.sessions.size === 0) {
        const waiters = this.emptyWaiters;
        this.emptyWaiters = [];
        waiters.forEach((waiter) => waiter());
      }
    });
    return { pid: pty.pid, title: titleOf(command.file) };
  }

  private async busy(sessionId: string): Promise<boolean> {
    const session = this.live(sessionId);
    if (session === undefined) {
      return false;
    }
    return this.spawner.busy(session.pty.pid);
  }

  private kill(sessionId: string): void {
    const session = this.live(sessionId);
    if (session === undefined) {
      return;
    }
    // A paused PTY may never drain into its exit; let it run out.
    session.flow.ack(Number.MAX_SAFE_INTEGER);
    try {
      session.pty.kill();
    } catch {
      // Already gone — its exit event ends the session.
    }
  }

  private live(sessionId: string): HostSession | undefined {
    const session = this.sessions.get(sessionId);
    return session !== undefined && !session.exited ? session : undefined;
  }
}

/**
 * A spawn error the pane can name (D-181): node-pty that would not load, or
 * a shell whose file is missing — node-pty's own *File not found:* on
 * Windows, `ENOENT` elsewhere.
 */
export function failureReason(error: unknown): HostFailureReason | undefined {
  if (error instanceof PtyModuleError) {
    return 'module';
  }
  const message = error instanceof Error ? error.message : String(error);
  const code = (error as { code?: unknown } | null)?.code;
  return code === 'ENOENT' || /^File not found/i.test(message) ? 'shell' : undefined;
}

/** The tab's first title: the executable's name without folder and extension. */
export function titleOf(file: string): string {
  const base = file.split(/[\\/]/).pop() ?? file;
  return base.replace(/\.(exe|cmd|bat|com)$/i, '') || file;
}
