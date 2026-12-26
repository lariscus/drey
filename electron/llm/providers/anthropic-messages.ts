/**
 * The Anthropic-Messages provider (ADR-0047): one client for both presets
 * that speak this dialect -- the Anthropic API itself and Z.ai GLM's
 * Coding-Plan endpoint (`https://api.z.ai/api/anthropic`); only the base
 * URL and the key differ.
 *
 * Dialect notes that shape the code: the system prompt is a top-level
 * parameter, not a message; `max_tokens` is REQUIRED (preset default
 * 4096, overridable per call); roles alternate strictly (the adapter
 * merges); tools are `{name, description, input_schema}` with `tool_use`
 * / `tool_result` content blocks. Streaming is SSE
 * (`content_block_delta`) for a request without tools and for every
 * round of the tool loop alike (a refused streamed round falls back to
 * non-streamed). No generation timeout (ADR-0014).
 */
import { LlmEndpoint } from '../../../shared/app-config';
import {
  CONTEXT_FULL,
  ModelRedirectError,
  LlmCapabilities,
  LlmChatResult,
  ChatMessage,
  AnthropicBlock,
  createAnthropicEventSink,
  reportedError,
  toAnthropicMessages,
  toAnthropicTools,
  usageOfBody,
  type StreamSink,
} from '../../../shared/llm';
import { cachedPayload } from './anthropic-cache';
import { LoggedHttp, type HttpCall, type HttpReply } from './logged-http';
import { LlmConnectionTest } from '../../../shared/ipc-api';
import { pinnedCall, type PinnedCall } from '../call-target';
import { ConnectionSource, LlmClient, LlmChatOptions } from '../llm-client';
import { LlmError } from '../llm-errors';
import { LlmDebugLog } from '../llm-debug-log';
import { RequestRound, runToolLoop } from '../tool-loop';

/** GET /models is a cheap reachability probe -- fail fast if nothing is listening. */
const LIST_TIMEOUT_MS = 8_000;

/** Anthropic requires an explicit output cap on every call. */
const DEFAULT_MAX_TOKENS = 4096;

/** The protocol version header the API expects. */
const ANTHROPIC_VERSION = '2023-06-01';

/*
 * `/messages` deliberately has NO timeout (ADR-0014) -- same reasoning as
 * the OpenAI-compat provider: the user cancels explicitly.
 */

const effortKey = (baseUrl: string, model: string | undefined): string => JSON.stringify([baseUrl, model ?? '']);

export class AnthropicMessagesProvider implements LlmClient {
  readonly id: 'anthropic' | 'zai-glm';
  private readonly http: LoggedHttp;
  /** The models, per endpoint, that refused an effort level. */
  private readonly noEffort = new Set<string>();

  constructor(
    id: 'anthropic' | 'zai-glm',
    private readonly config: ConnectionSource,
    debug: LlmDebugLog,
  ) {
    this.id = id;
    this.http = new LoggedHttp(id, debug, 'x-api-key');
  }

  capabilities(): LlmCapabilities {
    const { baseUrl, model } = this.config.get().llm;
    const takesEffort = !this.noEffort.has(effortKey(baseUrl.replace(/\/+$/, ''), model ?? undefined));
    return {
      tools: true,
      streaming: true,
      sessions: false,
      modelListing: true,
      imageAttachments: true,
      // Another vendor's endpoint of the same dialect: what it makes of a level is not known, so only a chosen one.
      ...(takesEffort ? { effort: this.id === 'anthropic' ? ('default' as const) : ('picked' as const) } : {}),
    };
  }

  /** The saved endpoint, or the caller's unsaved override (Settings "Test connection"). */
  private endpoint(override?: LlmEndpoint): LlmEndpoint {
    const { baseUrl, apiKey } = this.config.get().llm;
    const source = override ?? { baseUrl, apiKey };
    // The Messages API lives at `{base}/v1/messages`; the saved base URL is
    // the host root, so the version segment is appended here (trailing
    // slashes stripped first).
    const base = source.baseUrl.replace(/\/+$/, '');
    return { baseUrl: base, apiKey: source.apiKey };
  }

  private headers(endpoint: LlmEndpoint, extra?: Record<string, string>): Record<string, string> {
    const key = endpoint.apiKey;
    if (!key) {
      throw new LlmError('auth', 'This provider requires an API key — set one in Settings → Assistant.');
    }
    return {
      'content-type': 'application/json',
      'x-api-key': key,
      'anthropic-version': ANTHROPIC_VERSION,
      ...extra,
    };
  }

  private httpError(status: number, detail: string): LlmError {
    if (status === 401 || status === 403) {
      return new LlmError('auth', `HTTP ${status} — the endpoint rejected the API key.`);
    }
    return new LlmError('http', `HTTP ${status}${detail ? `: ${detail.slice(0, 200)}` : ''}`);
  }

  /** One request of a call to its pinned endpoint; one that has no key is logged as not sent. */
  private post(call: PinnedCall, body: string, extra?: Record<string, string>): HttpCall {
    const url = `${call.endpoint.baseUrl}/v1/messages`;
    try {
      return { address: call.endpoint.baseUrl, url, method: 'POST', headers: this.headers(call.endpoint, extra), body, signal: call.signal };
    } catch (err) {
      this.http.notSent('POST', url, err instanceof Error ? err.message : String(err));
      throw err;
    }
  }

  /** The same request with its answer streamed into `sink`. */
  private postStreamed(call: PinnedCall, body: string, sink: StreamSink, onDelta: (delta: string) => void): Promise<HttpReply> {
    return this.http.stream(this.post(call, body, { accept: 'text/event-stream' }), sink, onDelta);
  }

  /** Model ids from `GET /v1/models` (`data[].id`). */
  async listModels(override?: LlmEndpoint): Promise<string[]> {
    const endpoint = this.endpoint(override);
    const { status, text } = await this.http.send({
      address: endpoint.baseUrl,
      url: `${endpoint.baseUrl}/v1/models`,
      method: 'GET',
      headers: this.headers(endpoint),
      timeoutMs: LIST_TIMEOUT_MS,
    });
    if (status === 404) {
      // A dialect host without the listing endpoint (seen on some gateway
      // deployments) -- the Settings UI falls back to typing the id.
      throw new LlmError('http', `HTTP 404 — this host does not expose a model listing; type the model id instead.`);
    }
    if (status < 200 || status >= 300) {
      throw this.httpError(status, text);
    }
    const json = JSON.parse(text) as { data?: Array<{ id?: unknown }> };
    return (json.data ?? [])
      .map((entry) => entry.id)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);
  }

  /** Never rejects -- turns any failure into `{ ok: false, message }` for the Settings UI. */
  async testConnection(override?: LlmEndpoint): Promise<LlmConnectionTest> {
    const { baseUrl } = this.endpoint(override);
    try {
      const models = await this.listModels(override);
      return {
        ok: true,
        message:
          models.length > 0
            ? `Connected. ${models.length} model${models.length === 1 ? '' : 's'} available.`
            : 'Connected, but the endpoint lists no models — type its id below.',
        models,
      };
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        message:
          err instanceof ModelRedirectError
            ? detail
            : detail.startsWith('HTTP ')
              ? `${baseUrl} — ${detail}`
              : `Could not reach ${baseUrl} — ${detail}`,
        models: [],
      };
    }
  }

  /**
   * One `/v1/messages` exchange (or tool loop). The canonical transcript
   * is adapted (`system` lifted out, tool turns as blocks); streaming is
   * SSE whenever the caller passed `onDelta` — a plain request in one
   * streamed call, every round of a tool loop the same way (a refused
   * streamed round falls back to non-streamed).
   */
  async chat(messages: ChatMessage[], options: LlmChatOptions = {}): Promise<LlmChatResult> {
    const { llm } = this.config.get();
    const call = pinnedCall(messages, options, llm);
    const url = `${call.endpoint.baseUrl}/v1/messages`;
    if (!llm.enabled) {
      this.http.notSent('POST', url, 'LLM features are disabled in settings.');
      throw new LlmError('disabled', 'LLM features are disabled in settings.');
    }
    if (call.model === undefined) {
      this.http.notSent('POST', url, 'no model is selected in settings.');
      throw new LlmError('no-model', 'No model is selected in settings.');
    }

    const useTools =
      Array.isArray(options.tools) && options.tools.length > 0 && !!options.onToolCall;
    if (!useTools && options.onDelta) {
      return this.chatStreamed(messages, call);
    }
    return this.chatWithLoop(messages, call, useTools);
  }

  private requestBody(
    messages: ChatMessage[],
    options: PinnedCall,
    stream: boolean,
    toolWire: ReturnType<typeof toAnthropicTools> | null,
    forbidCalls = false,
  ): Record<string, unknown> {
    // A call that asks for the prompt cache (req-349) gets its breakpoints; every other call is the plain body.
    const cached = options.promptCache === true ? cachedPayload(messages, toolWire ?? undefined, { attachments: options.attachments, turn: options.imageTurn }) : null;
    const { system, messages: anthropicMessages } =
      cached === null
        ? toAnthropicMessages(messages, options.attachments, options.imageTurn)
        : { system: cached.system, messages: cached.messages };
    const body: Record<string, unknown> = {
      model: options.model,
      max_tokens: options.maxOutputTokens ?? DEFAULT_MAX_TOKENS,
      messages: anthropicMessages,
      stream,
    };
    // Some models reject the parameter outright (D-223): it rides only when the caller set one.
    if (options.temperature !== undefined) {
      body['temperature'] = options.temperature;
    }
    if (options.effort !== undefined) {
      body['output_config'] = { effort: options.effort };
    }
    if (system !== null) {
      body['system'] = system;
    }
    if (toolWire) {
      body['tools'] = cached?.tools ?? toolWire;
      if (forbidCalls) {
        body['tool_choice'] = { type: 'none' };
      }
    }
    return body;
  }

  /**
   * One request, and once more without `temperature` or the effort level when the endpoint answers HTTP 400 naming it
   * (D-223: a model that takes no temperature; an older one that takes no level). `sent` carries the options the call
   * sends with; a retry is kept in it, so the later rounds of the same call do not meet the 400 again. A refused
   * level is remembered for the model, so that its next call starts without it.
   */
  private async postWithoutRefused(
    sent: { current: PinnedCall },
    build: (options: PinnedCall) => Record<string, unknown>,
    post: (body: string, options: PinnedCall) => Promise<{ status: number; text: string }>,
  ): Promise<{ status: number; text: string }> {
    const key = effortKey(sent.current.endpoint.baseUrl, sent.current.model);
    if (this.noEffort.has(key)) {
      sent.current = { ...sent.current, effort: undefined };
    }
    let effortRefused = false;
    for (;;) {
      const now = sent.current;
      const reply = await post(JSON.stringify(build(now)), now);
      if (reply.status === 400 && now.temperature !== undefined && /temperature/i.test(reply.text)) {
        sent.current = { ...now, temperature: undefined };
      } else if (reply.status === 400 && now.effort !== undefined && /\beffort\b|output_config/i.test(reply.text)) {
        sent.current = { ...now, effort: undefined };
        effortRefused = true;
      } else {
        if (effortRefused && reply.status >= 200 && reply.status < 300) {
          this.noEffort.add(key);
        }
        return reply;
      }
    }
  }

  /** Single streamed request (no tools in play). */
  private async chatStreamed(
    messages: ChatMessage[],
    options: PinnedCall,
  ): Promise<LlmChatResult> {
    const sink = createAnthropicEventSink({ onReasoning: options.onReasoning });
    const { status, text } = await this.postWithoutRefused(
      { current: options },
      (sent) => this.requestBody(messages, sent, true, null),
      (body, sent) => this.postStreamed(sent, body, sink, options.onDelta!),
    );
    if (status < 200 || status >= 300) {
      throw this.httpError(status, text);
    }
    const assembled = sink.result();
    if (text === '') {
      // A thinking model can spend the whole output cap on its reasoning
      // (D-108): name that instead of a bare "no content".
      const hint =
        assembled.reasoning !== ''
          ? ` The reply carried ${assembled.reasoning.length} characters of the model's thinking instead — the output limit most likely cut it before the answer began. Raise the output limit in Settings → Assistant.`
          : '';
      throw new LlmError('bad-reply', `The endpoint returned no message content.${hint}`);
    }
    const usage = assembled.usage;
    return {
      text,
      ...(assembled.reasoning !== '' ? { reasoning: assembled.reasoning } : {}),
      ...(usage !== undefined ? { usage: { ...usage, rounds: 1 } } : {}),
      ...(assembled.truncated ? { truncated: true } : {}),
      ...(assembled.contextFull ? { contextFull: true as const } : {}),
    };
  }

  /**
   * The tool loop path: one request per round of the shared loop, every
   * round streamed when the caller passed `onDelta` (deltas through the
   * loop's `emit`, tool-use blocks assembled by the shared sink). A
   * streamed round the endpoint answers with HTTP 400 is retried
   * non-streamed once, and the call's rounds go non-streamed from there.
   */
  private chatWithLoop(
    messages: ChatMessage[],
    options: PinnedCall,
    useTools: boolean,
  ): Promise<LlmChatResult> {
    const toolWire = useTools ? toAnthropicTools(options.tools ?? []) : null;
    const loopOptions: LlmChatOptions = useTools ? options : { ...options, tools: [] };
    let streaming = options.onDelta !== undefined;
    const sent = { current: options };

    const request: RequestRound = async (convo, mode, _first, emit, emitReasoning) => {
      if (streaming) {
        const sink = createAnthropicEventSink({ onReasoning: emitReasoning });
        const { status, text } = await this.postWithoutRefused(
          sent,
          (now) => this.requestBody([...convo], now, true, mode === 'plain' ? null : toolWire, mode === 'closing'),
          (body, now) => this.postStreamed(now, body, sink, emit),
        );
        if (status === 400) {
          // The endpoint takes this request only unstreamed: retry the
          // round, and stop streaming this call's rounds.
          streaming = false;
        } else if (status < 200 || status >= 300) {
          throw this.httpError(status, text);
        } else {
          return sink.result();
        }
      }

      const { status, text } = await this.postWithoutRefused(
        sent,
        (now) => this.requestBody([...convo], now, false, mode === 'plain' ? null : toolWire, mode === 'closing'),
        (body, now) => this.http.send(this.post(now, body)),
      );
      if (status < 200 || status >= 300) {
        throw this.httpError(status, text);
      }

      let json: {
        content?: AnthropicBlock[];
        stop_reason?: unknown;
        usage?: unknown;
      };
      try {
        json = JSON.parse(text) as typeof json;
      } catch {
        // A 200 whose body is not JSON — a clean bad-reply instead of a
        // leaked SyntaxError (same stance as the OpenAI-compatible path).
        throw new LlmError(
          'bad-reply',
          'The endpoint returned a body that is not JSON.',
          text.slice(0, 200),
        );
      }
      const error = reportedError(json);
      if (error !== null) {
        throw new LlmError('http', `HTTP 200 — ${error}`);
      }
      const usage = usageOfBody('anthropic', json);
      const blocks = Array.isArray(json.content) ? json.content : [];
      // Thinking blocks (extended thinking switched on server-side) are a
      // receive-side shape `AnthropicBlock` does not carry — read them
      // tolerantly, they are display-only.
      const thinking = blocks
        .filter((block) => (block as { type?: string }).type === 'thinking')
        .map((block) => (block as { thinking?: unknown }).thinking)
        .filter((value): value is string => typeof value === 'string' && value !== '')
        .join('\n\n');
      return {
        text: blocks
          .filter((block): block is Extract<AnthropicBlock, { type: 'text' }> => block.type === 'text')
          .map((block) => block.text)
          .join(''),
        toolCalls: blocks
          .filter(
            (block): block is Extract<AnthropicBlock, { type: 'tool_use' }> =>
              block.type === 'tool_use',
          )
          .map((use) => ({
            id: use.id,
            type: 'function' as const,
            function: { name: use.name, arguments: JSON.stringify(use.input ?? {}) },
          })),
        truncated: json.stop_reason === 'max_tokens' || json.stop_reason === CONTEXT_FULL,
        ...(json.stop_reason === CONTEXT_FULL ? { contextFull: true as const } : {}),
        ...(thinking !== '' ? { reasoning: thinking } : {}),
        ...(usage !== undefined ? { usage } : {}),
      };
    };

    return runToolLoop(messages, loopOptions, request);
  }
}
