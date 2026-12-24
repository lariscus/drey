/**
 * The window's live feed (req-165/166): `GET /events` of each part's sessions
 * and the service's `GET /log/stream`, each re-opened every few seconds while
 * it is down: a part's sessions come and go, the service restarts on new
 * ports. Each event goes to the listener in the contract's shape.
 */
import type { ServiceWindowEvent, StreamEvent } from '../../shared/service-window/contract';
import type { FetchFn } from './json-http';
import type { Endpoint, ServiceEndpoints } from './service-endpoints';
import { logLineOf } from './snapshot-map';
import { SseParser, type SseEvent } from './sse-parser';

const RETRY_MS = 3_000;

type Listener = (event: ServiceWindowEvent) => void;

const isStreamEvent = (value: unknown): value is StreamEvent => typeof value === 'object' && value !== null && typeof (value as { kind?: unknown }).kind === 'string';

/** One server-sent event of a part's sessions, or of the log (`part` null), as the window's event; null for what the window does not draw. */
export function windowEventOf(part: string | null, sse: SseEvent): ServiceWindowEvent | null {
  try {
    const data = JSON.parse(sse.data) as unknown;
    if (part === null) {
      const line = typeof data === 'string' ? logLineOf(data) : null;
      return line === null ? null : { kind: 'log', line };
    }
    if (sse.event === 'line') {
      const { runId, event } = data as { runId?: unknown; event?: unknown };
      return typeof runId === 'string' && isStreamEvent(event) ? { kind: 'line', key: `${part}/${runId}`, event } : null;
    }
    return { kind: 'status' };
  } catch {
    return null;
  }
}

export class EventRelay {
  /** Ends the loop of the last start; null while stopped. */
  private stopping: AbortController | null = null;

  constructor(
    private readonly endpoints: ServiceEndpoints,
    private readonly listener: Listener,
    private readonly fetchFn: FetchFn = (url, init) => fetch(url, init),
  ) {}

  start(): void {
    if (this.stopping === null) {
      this.stopping = new AbortController();
      void this.loop(this.stopping.signal);
    }
  }

  stop(): void {
    this.stopping?.abort();
    this.stopping = null;
  }

  private async loop(signal: AbortSignal): Promise<void> {
    const open = new Set<string | null>();
    while (!signal.aborted) {
      const set = await this.endpoints.read();
      const sources: readonly (readonly [string | null, Endpoint])[] = set === null ? [] : [[null, set.control], ...Object.entries(set.sessions)];
      for (const [part, ep] of sources.filter(([source]) => !open.has(source))) {
        open.add(part);
        void this.follow(part, ep, signal).catch(() => undefined).then(() => {
          open.delete(part);
          if (!signal.aborted) {
            this.listener({ kind: 'status' });
          }
        });
      }
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    }
  }

  private async follow(part: string | null, ep: Endpoint, signal: AbortSignal): Promise<void> {
    const res = await this.fetchFn(`http://127.0.0.1:${ep.port}${part === null ? '/log/stream' : '/events'}`, { headers: { Authorization: `Bearer ${ep.token}` }, signal });
    if (!res.ok || res.body === null) {
      return;
    }
    const parser = new SseParser();
    const decoder = new TextDecoder();
    const reader = res.body.getReader();
    for (let chunk = await reader.read(); !chunk.done && !signal.aborted; chunk = await reader.read()) {
      for (const sse of parser.push(decoder.decode(chunk.value, { stream: true }))) {
        const event = windowEventOf(part, sse);
        if (event !== null) {
          this.listener(event);
        }
      }
    }
  }
}
