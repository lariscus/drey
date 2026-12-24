import type { DataEvent, ExitEvent } from '../shared/protocol';

/** One live session's listeners. */
export interface SessionSink {
  data(event: DataEvent): void;
  exit(event: ExitEvent): void;
}

/** Frames held for a session the renderer does not know yet, at most this many per session. */
const MAX_PENDING = 256;

/**
 * Routes the plugin's `data` / `exit` events to the pane that owns the
 * session (req-601b). A frame can arrive before `spawn`'s reply names the
 * session, so frames for an unknown id wait until it registers; frames for
 * a session the renderer already let go are dropped.
 */
export class SessionRouter {
  private readonly sinks = new Map<string, SessionSink>();
  private readonly pending = new Map<string, Array<{ kind: 'data'; event: DataEvent } | { kind: 'exit'; event: ExitEvent }>>();
  private readonly gone = new Set<string>();

  register(sessionId: string, sink: SessionSink): () => void {
    this.sinks.set(sessionId, sink);
    const waiting = this.pending.get(sessionId) ?? [];
    this.pending.delete(sessionId);
    for (const item of waiting) {
      if (item.kind === 'data') {
        sink.data(item.event);
      } else {
        sink.exit(item.event);
      }
    }
    return () => {
      this.sinks.delete(sessionId);
      this.gone.add(sessionId);
    };
  }

  data(event: DataEvent): void {
    const sink = this.sinks.get(event.sessionId);
    if (sink !== undefined) {
      sink.data(event);
    } else {
      this.hold(event.sessionId, { kind: 'data', event });
    }
  }

  exit(event: ExitEvent): void {
    const sink = this.sinks.get(event.sessionId);
    if (sink !== undefined) {
      sink.exit(event);
    } else {
      this.hold(event.sessionId, { kind: 'exit', event });
    }
  }

  private hold(sessionId: string, item: { kind: 'data'; event: DataEvent } | { kind: 'exit'; event: ExitEvent }): void {
    if (this.gone.has(sessionId)) {
      return;
    }
    const list = this.pending.get(sessionId) ?? [];
    if (list.length < MAX_PENDING) {
      list.push(item);
    }
    this.pending.set(sessionId, list);
  }
}
