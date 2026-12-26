/**
 * The bridge between Playwright and one page of Drey: Playwright speaks the browser engine's protocol, Electron takes it
 * for a page with `webContents.debugger`. No port is opened, so no other program can steer Drey.
 *
 * Playwright expects a whole browser and asks it a few things first. It is told of one browser with this one page.
 */
import type { Debugger } from 'electron';

interface Message {
  readonly id?: number;
  readonly method?: string;
  readonly params?: Record<string, unknown>;
  readonly sessionId?: string;
  readonly result?: unknown;
  readonly error?: { readonly code: number; readonly message: string };
}

/** The names of the page's own session and of the browser's one store: the engine's are not needed here. */
const PAGE = 'page';
const CONTEXT = 'store';

export class DebuggerTransport {
  onmessage?: (message: object) => void;
  onclose?: (reason?: string) => void;
  private readonly heard = (_event: unknown, method: string, params: Record<string, unknown>, sessionId: string): void =>
    this.onmessage?.({ method, params, sessionId: sessionId === '' || sessionId === undefined ? PAGE : sessionId });
  private readonly ended = (_event: unknown, reason: string): void => this.end(reason);
  private over = false;

  /** Throws when something else is attached to the page already. */
  constructor(private readonly engine: Debugger) {
    engine.attach('1.3');
    engine.on('message', this.heard);
    engine.on('detach', this.ended);
  }

  send(asked: object): void {
    const message = asked as Message;
    const { id, sessionId } = message;
    void this.run(message).then(
      (result) => this.onmessage?.({ id, sessionId, result }),
      (error: unknown) => this.onmessage?.({ id, sessionId, error: { code: -32000, message: error instanceof Error ? error.message : String(error) } }),
    );
  }

  close(): void {
    if (this.over) {
      return;
    }
    this.end('closed');
    if (this.engine.isAttached()) {
      this.engine.detach();
    }
  }

  private end(reason: string): void {
    if (!this.over) {
      this.over = true;
      this.engine.removeListener('message', this.heard);
      this.engine.removeListener('detach', this.ended);
      this.onclose?.(reason);
    }
  }

  private async run({ method = '', params = {}, sessionId }: Message): Promise<unknown> {
    if (sessionId !== undefined) {
      return this.engine.sendCommand(method, params, sessionId === PAGE ? undefined : sessionId);
    }
    if (method === 'Browser.getVersion') {
      return { protocolVersion: '1.3', product: `Chrome/${process.versions.chrome ?? ''}`, userAgent: '', revision: '', jsVersion: '' };
    }
    if (method === 'Target.setAutoAttach') {
      const { targetInfo } = (await this.engine.sendCommand('Target.getTargetInfo')) as { targetInfo: Record<string, unknown> };
      this.onmessage?.({
        method: 'Target.attachedToTarget',
        params: { sessionId: PAGE, waitingForDebugger: false, targetInfo: { ...targetInfo, type: 'page', attached: true, browserContextId: CONTEXT } },
      });
    }
    return {};
  }
}
