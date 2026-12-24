import { setTimeout as pause } from 'node:timers/promises';
import { DREY_ROUTE } from './control/drey-routes';

/** The control port of the service this Drey uses. */
export interface ControlEndpoint {
  readonly port: number;
  readonly token: string;
}

export interface DreyPresenceDeps {
  /** The connection broke, and again at every try that did not bring it back. */
  readonly lost?: () => void;
  readonly retryMs?: number;
}

/**
 * Tells the service that this Drey is here, by a connection that stays open until {@link leave} or until the process
 * ends. A connection that breaks is opened again, and `lost` hears each time that there is none. A service older than
 * the route ends it: there is nothing to hold open.
 */
export class DreyPresence {
  private current: AbortController | null = null;
  private at: string | null = null;
  private running: Promise<void> = Promise.resolve();
  private open = false;

  constructor(private readonly deps: DreyPresenceDeps = {}) {}

  /** Whether the service counts this Drey now. */
  get held(): boolean {
    return this.open;
  }

  /** Moves to this service; the one it is with already is kept. */
  be(endpoint: ControlEndpoint): void {
    const at = `${endpoint.port} ${endpoint.token}`;
    if (this.at === at) {
      return;
    }
    this.leave();
    const stop = new AbortController();
    this.current = stop;
    this.at = at;
    this.running = this.hold(endpoint, stop.signal).finally(() => {
      if (this.current === stop) {
        this.leave();
      }
    });
  }

  leave(): void {
    this.open = false;
    this.current?.abort();
    this.current = null;
    this.at = null;
  }

  /** Resolves once the connection has ended for good. */
  idle(): Promise<void> {
    return this.running;
  }

  private async hold(endpoint: ControlEndpoint, signal: AbortSignal): Promise<void> {
    for (;;) {
      const ended = await this.once(endpoint, signal);
      if (signal.aborted || ended === 'unknown route') {
        return;
      }
      this.deps.lost?.();
      if (ended === 'none') {
        await pause(this.deps.retryMs ?? 2_000, undefined, { signal }).catch(() => undefined);
      }
    }
  }

  /** One connection until it ends; `none` when there was none to be had. */
  private async once({ port, token }: ControlEndpoint, signal: AbortSignal): Promise<'broke' | 'none' | 'unknown route'> {
    try {
      const reply = await fetch(`http://127.0.0.1:${port}${DREY_ROUTE}`, { headers: { authorization: `Bearer ${token}` }, signal });
      if (reply.status === 404) {
        return 'unknown route';
      }
      if (!reply.ok || reply.body === null) {
        return 'none';
      }
      if (signal.aborted) {
        return 'broke';
      }
      this.open = true;
      await reply.body.pipeTo(new WritableStream(), { signal }).catch(() => undefined);
      if (!signal.aborted) {
        this.open = false;
      }
      return 'broke';
    } catch {
      return 'none';
    }
  }
}
