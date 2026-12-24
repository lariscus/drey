/**
 * The one place an HTTP provider's request leaves the app, whichever dialect it speaks. Every call is recorded in the
 * debug log (URL, headers with the key masked, body, status, timing, answer), so the LLM settings pane can show what
 * went out and hand back a runnable `curl`.
 *
 * A generation has NO timeout (ADR-0014, `modelFetch`): only the caller's signal ends one, and a Stop rejects as an `AbortError` at
 * any point, also while a body is read.
 */
import type { LlmProviderId } from '../../../shared/app-config';
import { cancelledError, isSignalAborted } from '../../../shared/abort';
import { maskAuthorizationHeader, modelFetch, truncate, type StreamSink } from '../../../shared/llm';
import type { LlmDebugLog } from '../llm-debug-log';
import { readSse, type StreamProgress } from './sse-read';

/** Local `HH:mm:ss.mmm` -- debug entries are read next to each other, not sorted. */
function stamp(date: Date): string {
  const pad = (v: number, n = 2): string => String(v).padStart(n, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
}

export interface HttpCall {
  /** The connection's address, which `url` lies under: a redirect to another one is not followed (`modelFetch`). */
  readonly address: string;
  readonly url: string;
  readonly method: 'GET' | 'POST';
  readonly headers: Record<string, string>;
  readonly body?: string;
  /** Only for a cheap probe; a generation has none. */
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
}

export interface HttpReply {
  readonly status: number;
  readonly text: string;
}

/** What became of a call, as far as it came: filled while it runs, so a broken one is logged with what it had. */
interface Progress {
  status: number | null;
  /** The answer as the log shows it; null = nothing of it arrived. */
  answer: () => string | null;
}

const isOk = (status: number): boolean => status >= 200 && status < 300;

export class LoggedHttp {
  /** `keyHeader`: the header that carries the key, masked in the log. */
  constructor(
    private readonly provider: LlmProviderId,
    private readonly debug: LlmDebugLog,
    private readonly keyHeader: 'authorization' | 'x-api-key',
  ) {}

  /**
   * Records a call that was refused *before* any HTTP happened (no model
   * selected, master switch off). Without this the log is silent about
   * exactly the cases where nothing reaches the server, which is the most
   * confusing failure of all -- "I pressed the button and nothing appeared".
   */
  notSent(method: 'GET' | 'POST', url: string, reason: string): void {
    this.debug.record({
      at: stamp(new Date()),
      provider: this.provider,
      method,
      url,
      headers: {},
      authSent: false,
      body: null,
      status: null,
      durationMs: 0,
      responseBody: null,
      error: `Not sent — ${reason}`,
    });
  }

  /** One request and its whole answer; JSON parsing is the caller's job. */
  send(call: HttpCall): Promise<HttpReply> {
    return this.logged(call, async (progress) => {
      const res = await this.fetch(call);
      progress.status = res.status;
      const text = await this.bodyOf(res, call.signal);
      progress.answer = () => text;
      return { status: res.status, text };
    });
  }

  /**
   * The streamed variant: every text delta reaches `onDelta` as it arrives, and `sink` holds the assembled reply. The
   * log shows the assembled text instead of the raw frames. A refusal comes back as its status and words.
   */
  stream(call: HttpCall, sink: StreamSink, onDelta: (delta: string) => void): Promise<HttpReply> {
    return this.logged(call, async (progress) => {
      const res = await this.fetch(call);
      progress.status = res.status;
      if (!isOk(res.status) || res.body === null) {
        const text = await this.bodyOf(res, call.signal);
        progress.answer = () => text;
        return { status: res.status, text };
      }
      const read: StreamProgress = { text: '', chunks: 0 };
      progress.answer = () => `[SSE stream, ${read.chunks} chunk(s)]\n${read.text}`;
      await readSse(res.body, sink, onDelta, read);
      return { status: res.status, text: read.text };
    });
  }

  private fetch(call: HttpCall): Promise<Response> {
    const request = { method: call.method, headers: call.headers, body: call.body };
    return call.timeoutMs === undefined
      ? modelFetch(call.address, call.url, { ...request, signal: call.signal })
      : modelFetch(call.address, call.url, { ...request, signal: AbortSignal.timeout(call.timeoutMs) }, fetch);
  }

  /** The body's text. A refusal whose words did not arrive is still a refusal; an answer that broke off is a failure. */
  private async bodyOf(res: Response, signal: AbortSignal | undefined): Promise<string> {
    try {
      return await res.text();
    } catch (error) {
      if (isSignalAborted(signal)) {
        throw cancelledError();
      }
      if (isOk(res.status)) {
        throw error;
      }
      return '';
    }
  }

  private async logged(call: HttpCall, run: (progress: Progress) => Promise<HttpReply>): Promise<HttpReply> {
    const startedAt = Date.now();
    const at = stamp(new Date());
    const progress: Progress = { status: null, answer: () => null };
    const record = (error: string | null): void => {
      const answer = progress.answer();
      this.debug.record({
        at,
        provider: this.provider,
        method: call.method,
        url: call.url,
        // Masked copy -- the real key must never reach the renderer or a screenshot.
        headers: Object.fromEntries(Object.entries(call.headers).map(([name, value]) => [name, name === this.keyHeader ? maskAuthorizationHeader(value) : value])),
        authSent: this.keyHeader in call.headers,
        body: call.body !== undefined ? truncate(call.body) : null,
        status: progress.status,
        durationMs: Date.now() - startedAt,
        responseBody: answer === null ? null : truncate(answer),
        error,
      });
    };
    try {
      const reply = await run(progress);
      record(null);
      return reply;
    } catch (err) {
      record(err instanceof Error ? `${err.name}: ${err.message}` : String(err));
      throw err;
    }
  }
}
