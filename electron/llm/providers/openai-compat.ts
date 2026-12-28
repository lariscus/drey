/**
 * The OpenAI-compat provider (ADR-0047): the generalised former
 * `LmStudioClient`. One client serves `lmstudio` (the default local
 * endpoint), `openai-compat` (any user-typed URL -- Ollama, vLLM,
 * llama.cpp, Unsloth Desktop) and `openrouter` (hosted, bearer key
 * required, vendor-prefixed model slugs) -- same two endpoints, same
 * `Authorization: Bearer` convention.
 *
 * Streaming is SSE whenever the caller passed `onDelta`: a request
 * without tools in one streamed call, and every round of a tool loop
 * streamed the same way (text deltas forwarded through the loop's
 * `emit`, tool calls assembled by the shared sink). A streamed round the
 * endpoint refuses with HTTP 400 is retried non-streamed — some local
 * servers take tools only unstreamed — and the call's rounds go
 * non-streamed from there. `GET /models` keeps its 8 s reachability
 * deadline; generation has none (ADR-0014) -- the user cancels.
 *
 * `electron/`-only; the request/reply shaping lives in `shared/llm.ts`
 * and the pure wire adapters in `shared/llm/adapters.ts`, where the
 * Vitest suite covers the fragile part.
 */
import { LlmEndpoint } from '../../../shared/app-config';
import {
  ModelRedirectError,
  LlmCapabilities,
  LlmChatResult,
  ChatMessage,
  buildOpenAiUserContent,
  createOpenAiChunkSink,
  reportedError,
  toOpenAiTools,
  usageOfBody,
  type StreamSink,
  RefusedParameters,
  type AskedParameters,
} from '../../../shared/llm';
import { LlmConnectionTest } from '../../../shared/ipc-api';
import { pinnedCall, type PinnedCall } from '../call-target';
import { ConnectionSource, LlmClient, LlmChatOptions } from '../llm-client';
import { LlmError } from '../llm-errors';
import { LlmDebugLog } from '../llm-debug-log';
import { ModelReply, RequestRound, ToolMode, runToolLoop, toChatToolCall } from '../tool-loop';
import { LoggedHttp, type HttpCall, type HttpReply } from './logged-http';

type OpenAiToolWire = ReturnType<typeof toOpenAiTools>[number];

/** GET /models is a cheap reachability probe -- fail fast if nothing is listening. */
const LIST_TIMEOUT_MS = 8_000;

/*
 * `/chat/completions` deliberately has NO timeout (ADR-0014). A local
 * model on consumer hardware routinely thinks for minutes, and any
 * deadline we pick is wrong in both directions. The user gets an explicit
 * Cancel instead (`electron/llm/llm-tasks.ts`).
 */

const askedOf = (options: LlmChatOptions): AskedParameters => ({ maxOutputTokens: options.maxOutputTokens, temperature: options.temperature ?? 0.2, effort: options.effort });

export class OpenAiCompatProvider implements LlmClient {
  /** Adds temperature, output limit and effort level to a request, in the form the endpoint takes them. */
  private readonly parameters = new RefusedParameters();
  readonly id: 'lmstudio' | 'openai-compat' | 'openrouter';
  private readonly http: LoggedHttp;

  constructor(
    id: 'lmstudio' | 'openai-compat' | 'openrouter',
    private readonly config: ConnectionSource,
    debug: LlmDebugLog,
  ) {
    this.id = id;
    this.http = new LoggedHttp(id, debug, 'authorization');
  }

  capabilities(): LlmCapabilities {
    const { baseUrl, model } = this.config.get().llm;
    return {
      tools: true,
      streaming: true,
      sessions: false,
      modelListing: true,
      imageAttachments: true,
      ...(this.parameters.takesEffort(baseUrl.replace(/\/+$/, ''), model ?? '') ? { effort: 'picked' as const } : {}),
    };
  }

  /** The saved endpoint, or the caller's unsaved override (Settings "Test connection"). */
  private endpoint(override?: LlmEndpoint): LlmEndpoint {
    const { baseUrl, apiKey } = this.config.get().llm;
    const source = override ?? { baseUrl, apiKey };
    return { baseUrl: source.baseUrl.replace(/\/+$/, ''), apiKey: source.apiKey };
  }

  /**
   * `Authorization: Bearer <key>` when a key is configured, nothing
   * otherwise -- sending an empty bearer would make a server that doesn't
   * need auth reject a request it would otherwise have served.
   */
  private authHeaders(endpoint: LlmEndpoint): Record<string, string> {
    return endpoint.apiKey ? { authorization: `Bearer ${endpoint.apiKey}` } : {};
  }

  /**
   * Turns an HTTP failure into something actionable in the Settings pane --
   * 401/403 almost always means the API key, not the URL.
   */
  private httpError(status: number, detail: string, endpoint: LlmEndpoint): LlmError {
    if (status === 401 || status === 403) {
      return new LlmError(
        'auth',
        endpoint.apiKey
          ? `HTTP ${status}: the endpoint rejected the API key.`
          : `HTTP ${status}: this endpoint requires an API key.`,
      );
    }
    return new LlmError('http', `HTTP ${status}${detail ? `: ${detail.slice(0, 200)}` : ''}`);
  }

  private post(endpoint: LlmEndpoint, body: string, signal: AbortSignal | undefined): HttpCall {
    return {
      address: endpoint.baseUrl,
      url: `${endpoint.baseUrl}/chat/completions`,
      method: 'POST',
      headers: { 'content-type': 'application/json', ...this.authHeaders(endpoint) },
      body,
      signal,
    };
  }

  /** The same request with its answer streamed into `sink`. */
  private postStreamed(call: PinnedCall, body: string, sink: StreamSink, onDelta: (delta: string) => void): Promise<HttpReply> {
    const request = this.post(call.endpoint, body, call.signal);
    return this.http.stream({ ...request, headers: { ...request.headers, accept: 'text/event-stream' } }, sink, onDelta);
  }

  /**
   * Model ids advertised by the endpoint (`data[].id`). Throws on any
   * transport/HTTP error. `override` lets the Settings screen probe the
   * URL/key currently typed in, before they are saved.
   */
  async listModels(override?: LlmEndpoint): Promise<string[]> {
    const endpoint = this.endpoint(override);
    const { status, text } = await this.http.send({
      address: endpoint.baseUrl,
      url: `${endpoint.baseUrl}/models`,
      method: 'GET',
      headers: this.authHeaders(endpoint),
      timeoutMs: LIST_TIMEOUT_MS,
    });
    if (status < 200 || status >= 300) {
      throw this.httpError(status, text, endpoint);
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
            : 'Connected, but the server lists no models. Load one, or type its id below.',
        models,
      };
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        // An HTTP status means we DID reach it -- don't claim otherwise.
        message:
          err instanceof ModelRedirectError
            ? detail
            : detail.startsWith('HTTP ')
              ? `${baseUrl}: ${detail}`
              : `Could not reach ${baseUrl}: ${detail}`,
        models: [],
      };
    }
  }

  /**
   * One `/chat/completions` exchange (or tool loop), returning the
   * assistant message text. Rejects when LLM features are off, no model
   * is selected, the server errors, or `options.signal` is aborted (the
   * user pressed Cancel). No timeout -- see the note at the top.
   *
   * With `options.tools`, the reply may be one or more `tool_calls`
   * instead of prose: each is run through `options.onToolCall` and the
   * result fed back, looping up to `maxToolRounds` until the model
   * returns text. A server that rejects the `tools` parameter outright
   * is retried once without it (capability fallback). With `onDelta`
   * every round is streamed (a refused streamed round falls back to
   * non-streamed); without it the loop runs non-streamed and the final
   * text reaches `onDelta` as exactly one call.
   */
  async chat(messages: ChatMessage[], options: LlmChatOptions = {}): Promise<LlmChatResult> {
    const { llm } = this.config.get();
    const call = pinnedCall(messages, options, llm);
    const url = `${call.endpoint.baseUrl}/chat/completions`;
    if (!llm.enabled) {
      this.http.notSent('POST', url, 'Language models are off.');
      throw new LlmError('disabled', 'Language models are off.');
    }
    if (call.model === undefined) {
      this.http.notSent('POST', url, 'no model is selected in settings.');
      throw new LlmError('no-model', 'No model is selected in settings.');
    }

    // Always the saved endpoint -- actions and Ask run against settings the
    // user actually committed, never an in-flight Settings draft.
    const useTools =
      Array.isArray(options.tools) && options.tools.length > 0 && !!options.onToolCall;

    if (!useTools && options.onDelta) {
      return this.chatStreamed(messages, call);
    }
    return this.chatWithLoop(messages, call, useTools);
  }

  /** Single streamed request (no tools in play). */
  private async chatStreamed(
    messages: ChatMessage[],
    options: PinnedCall,
  ): Promise<LlmChatResult> {
    const { model, endpoint } = options;
    const body: Record<string, unknown> = {
      model,
      messages: this.withAttachmentContent([...messages], options),
      stream: true,
      // The counters ride the stream's last chunk only when asked for (req-349).
      stream_options: { include_usage: true },
    };
    const sink = createOpenAiChunkSink({ onReasoning: options.onReasoning });
    const { status, text } = await this.parameters.forCall(endpoint.baseUrl, askedOf(options))(body, (json) =>
      this.postStreamed(options, json, sink, options.onDelta!),
    );
    if (status < 200 || status >= 300) {
      throw this.httpError(status, text, endpoint);
    }
    const assembled = sink.result();
    if (text === '') {
      // A thinking model can spend the whole output cap on its reasoning
      // (D-108): name that instead of a bare "no content".
      const hint =
        assembled.reasoning !== ''
          ? ` The reply carried ${assembled.reasoning.length} characters of the model's thinking instead: the output limit most likely cut it before the answer began. Raise the output limit in Settings → Assistant.`
          : '';
      throw new LlmError('bad-reply', `The endpoint returned no message content.${hint}`);
    }
    const usage = assembled.usage;
    return {
      text,
      ...(assembled.reasoning !== '' ? { reasoning: assembled.reasoning } : {}),
      ...(usage !== undefined ? { usage: { ...usage, rounds: 1 } } : {}),
      ...(assembled.truncated ? { truncated: true } : {}),
    };
  }

  /**
   * The tool loop path: one request per round of the shared loop. A
   * caller that passed `onDelta` gets every round streamed (deltas
   * through the loop's `emit`, tool calls assembled by the shared
   * sink); a streamed round the endpoint answers with HTTP 400 is
   * retried non-streamed once, and the call's rounds go non-streamed
   * from there — some local servers take tools only unstreamed, and
   * that must not degrade the call to no tools.
   */
  private chatWithLoop(
    messages: ChatMessage[],
    options: PinnedCall,
    useTools: boolean,
  ): Promise<LlmChatResult> {
    const { model, endpoint } = options;
    // Read in each round: a guide the model read may have brought tools along.
    const toolWire = (): OpenAiToolWire[] => toOpenAiTools(options.tools ?? []);
    const loopOptions: LlmChatOptions = useTools ? options : { ...options, tools: [] };
    let streaming = options.onDelta !== undefined;
    // Inside the rules for a 400 below: a refused parameter is no refusal of the tools or of streaming.
    const withParameters = this.parameters.forCall(endpoint.baseUrl, askedOf(options));

    const roundBody = (convo: readonly ChatMessage[], mode: ToolMode, stream: boolean): Record<string, unknown> => {
      const body: Record<string, unknown> = {
        model,
        // The wire array may carry vision content parts on the last user
        // turn -- wider than the canonical `ChatMessage`, JSON either way.
        messages: this.withAttachmentContent([...convo], options),
        stream,
        ...(stream ? { stream_options: { include_usage: true } } : {}),
      };
      if (mode !== 'plain' && useTools) {
        body['tools'] = toolWire();
        body['tool_choice'] = mode === 'closing' ? 'none' : 'auto';
      }
      return body;
    };

    const nonStreamedRound = async (
      convo: readonly ChatMessage[],
      mode: ToolMode,
      first: boolean,
    ): Promise<ModelReply | 'tools-rejected'> => {
      const { status, text } = await withParameters(roundBody(convo, mode, false), (body) =>
        this.http.send(this.post(endpoint, body, options.signal)),
      );

      if (status === 400 && mode === 'tools' && first) {
        // This server doesn't understand `tools`: the loop retries without
        // them. Only on the first request -- a 400 after tools ran is a
        // real error (a transcript the server refuses, a full context).
        return 'tools-rejected';
      }
      if (status < 200 || status >= 300) {
        throw this.httpError(status, text, endpoint);
      }

      let json: {
        choices?: Array<{
          finish_reason?: unknown;
          message?: {
            content?: unknown;
            tool_calls?: unknown;
            reasoning_content?: unknown;
            reasoning?: unknown;
          };
        }>;
        usage?: unknown;
      };
      try {
        json = JSON.parse(text) as typeof json;
      } catch {
        // A 200 whose body is not JSON (a proxy's HTML error page, a
        // truncated stream collected as text) — as a clean bad-reply
        // instead of a leaked SyntaxError.
        throw new LlmError(
          'bad-reply',
          'The endpoint returned a body that is not JSON.',
          text.slice(0, 200),
        );
      }
      // OpenRouter reports some failures as HTTP 200 with an error body.
      const error = reportedError(json);
      if (error !== null) {
        throw new LlmError('http', `HTTP 200: ${error}`);
      }
      const usage = usageOfBody('openai', json);
      const choice = json.choices?.[0];
      const message = choice?.message;
      const rawCalls: unknown[] = Array.isArray(message?.tool_calls) ? message.tool_calls : [];
      const rawReasoning = message?.reasoning_content ?? message?.reasoning;
      return {
        text: typeof message?.content === 'string' ? message.content : '',
        toolCalls: rawCalls.map((raw, index) => toChatToolCall(raw, index)),
        truncated: choice?.finish_reason === 'length',
        ...(typeof rawReasoning === 'string' && rawReasoning !== ''
          ? { reasoning: rawReasoning }
          : {}),
        ...(usage !== undefined ? { usage } : {}),
      };
    };

    const request: RequestRound = async (convo, mode, first, emit, emitReasoning) => {
      if (streaming) {
        const sink = createOpenAiChunkSink({ onReasoning: emitReasoning });
        const { status, text } = await withParameters(roundBody(convo, mode, true), (body) =>
          this.postStreamed(options, body, sink, emit),
        );
        if (status === 400) {
          // The endpoint takes this request only unstreamed: retry the
          // round, and stop streaming this call's rounds.
          streaming = false;
        } else if (status < 200 || status >= 300) {
          throw this.httpError(status, text, endpoint);
        } else {
          return sink.result();
        }
      }
      return nonStreamedRound(convo, mode, first);
    };

    return runToolLoop(messages, loopOptions, request);
  }

  /** The messages with the images of the call in the owner's turn (`imageTurn`), and those a tool showed in the turn after it. */
  private withAttachmentContent(convo: ChatMessage[], options: PinnedCall): unknown[] {
    return convo.map((message, index) => {
      const { pictures = [], ...wire } = message;
      const images = [...(index === options.imageTurn ? (options.attachments ?? []) : []), ...pictures];
      return images.length === 0 ? wire : { ...wire, content: buildOpenAiUserContent(message.content ?? '', images) };
    });
  }
}
