/**
 * How a streamed answer breaks after its HTTP 200: the endpoint reports an error inside the stream, or the stream ends
 * without its end marker. Both dialects' sinks throw this one failure; each host words it as its own error.
 */

/** `reported`: the endpoint sent an error; `unfinished`: the stream ended before the answer did. */
export type StreamFailureKind = 'reported' | 'unfinished';

const DETAIL_MAX = 200;

export class StreamFailure extends Error {
  /** The endpoint's own words, cut; empty when it gave none. */
  readonly detail: string;

  constructor(
    readonly kind: StreamFailureKind,
    detail = '',
  ) {
    super(kind === 'reported' ? `the endpoint reported an error${detail === '' ? '' : `: ${detail.slice(0, DETAIL_MAX)}`}` : 'the stream ended before the answer was complete');
    this.name = 'StreamFailure';
    this.detail = detail.slice(0, DETAIL_MAX);
  }
}

const filled = (value: unknown): value is string => typeof value === 'string' && value !== '';

/**
 * The error a payload carries, in the endpoint's words: `{"error": {"message"}}` or `{"error": "text"}`
 * (OpenAI-compatible) and `{"type": "error", "error": {...}}` (Anthropic). Null when it carries none; some servers
 * send `"error": null` or `{}` on every chunk, which is none.
 */
export function reportedError(payload: unknown): string | null {
  if (payload === null || typeof payload !== 'object') {
    return null;
  }
  const { type, error, message } = payload as { type?: unknown; error?: unknown; message?: unknown };
  if (filled(error)) {
    return error;
  }
  if (error !== null && typeof error === 'object' && Object.keys(error).length > 0) {
    const named = error as { message?: unknown; type?: unknown };
    return [named.message, named.type].find(filled) ?? JSON.stringify(error);
  }
  return type === 'error' ? (filled(message) ? message : '') : null;
}

/** Whether the answer said that it is over: its stop reason, or the dialect's end marker. */
export class EndMark {
  private seen = false;
  readonly end = (): void => {
    this.seen = true;
  };
  readonly assertEnded = (): void => {
    if (!this.seen) {
      throw new StreamFailure('unfinished');
    }
  };
}

/** Throws when `payload` is an error of the endpoint; a frame of the answer never carries one. */
export function refuseError(payload: unknown): void {
  const error = reportedError(payload);
  if (error !== null) {
    throw new StreamFailure('reported', error);
  }
}
