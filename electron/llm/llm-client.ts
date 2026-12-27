/**
 * The narrow contract every LLM backend implements (ADR-0047): extracted
 * from `LmStudioClient`'s public surface so the hosted dialects (OpenRouter
 * via the same OpenAI-compat client, Anthropic Messages for the Anthropic
 * API and Z.ai GLM) and the CLI backends (Claude Code headless, GitHub
 * Copilot CLI) can all stand in, with `LlmRouter` picking one per call.
 *
 * Main-process only: the renderer never sees this type. It deliberately
 * does NOT live in `shared/llm/` -- `LlmConnectionTest` is declared in
 * `shared/ipc-api.ts`, which already type-imports from `shared/llm`, so a
 * `shared/llm/llm-client.ts` would close a file-level import cycle for no
 * gain (the same note the ADR-0040 branch recorded).
 */
import type { LlmConnection, LlmEndpoint } from '../../shared/app-config';
import type { LlmProviderId } from '../../shared/app-config';
import {
  ChatAttachment,
  ClearedAnswer,
  ContextRoom,
  EffortLevel,
  LlmCapabilities,
  LlmChatResult,
  ChatMessage,
  ToolAnswer,
  ToolCallEvent,
  ToolSpec,
} from '../../shared/llm';
import { LlmConnectionTest } from '../../shared/ipc-api';

/** The option bag `chat()` accepts; every field is optional and every provider honours its capability subset. */
export interface LlmChatOptions {
  temperature?: number;
  /** req-698: the model of this one call on the active provider; absent = `llm.model` from Settings. */
  model?: string;
  /**
   * ADR-0014: the ONLY cancellation path. No provider applies a generation
   * timeout -- the user cancels instead. Rejects with the fetch
   * `AbortError` (CLI providers kill their process tree and reject with
   * `name: 'AbortError'`), so `isAbortError` keeps working everywhere.
   */
  signal?: AbortSignal;
  /** Canonical tool descriptions; ignored by providers with `tools: false`. */
  tools?: ToolSpec[];
  /**
   * Runs one tool call; the resolved text goes back to the model as the
   * tool result. The third parameter is the call's cancellation signal
   * (SDK 1.36): a tool that waits on the user races its waits against
   * it and rejects with an `AbortError`-shaped error, which the loop
   * lets through instead of flattening into an `Error:` result.
   */
  onToolCall?: (name: string, argsJson: string, signal?: AbortSignal) => Promise<ToolAnswer>;
  /** Round budget of the tool loop (`DEFAULT_TOOL_ROUNDS` when absent); see `tool-loop.ts`. */
  maxToolRounds?: number;
  /** The model's context window, where it is known: the tool loop ends before it (`ToolLoopOptions.room`). */
  room?: ContextRoom;
  /** An answer of the loop no longer goes to the model (`ToolLoopOptions.onCleared`). */
  onCleared?: (cleared: ClearedAnswer) => void;
  /** req-677: tools whose answer ends the turn as its text (`ToolLoopOptions.finalTools`). */
  finalTools?: readonly string[];
  /** Progress of the tool loop: one `start` and one `end` per tool call. */
  onToolEvent?: (event: ToolCallEvent) => void;
  /**
   * Incremental text. Without a tool loop the provider streams it — one
   * that cannot stream MUST still call this exactly once with the full
   * text when a callback was passed, so callers never branch on
   * capability to render the reply. With a tool loop the LOOP forwards:
   * every streamed round's deltas as they arrive, and exactly one call
   * with the full text when the final round did not stream.
   */
  onDelta?: (delta: string) => void;
  /**
   * Incremental reasoning — the model's own thinking as it streams in
   * (OpenAI-compatible `reasoning_content`, Anthropic thinking deltas).
   * Same forwarding contract as `onDelta`: the loop forwards every
   * streamed round's fragments as they arrive. Never part of `text`.
   */
  onReasoning?: (delta: string) => void;
  /** Continue a provider-side session (Claude Code `--resume`) instead of replaying history. */
  sessionRef?: string;
  /** Images attached to the LAST user message; ignored unless `capabilities().imageAttachments`. */
  attachments?: ChatAttachment[];
  /**
   * Ask the provider to cache this call's prompt prefix (req-349): the Anthropic dialect sets
   * `cache_control` breakpoints after the tool and system block, after the history and — inside a
   * tool loop — on the newest tool result. Off by default: a one-shot call (a tag suggestion, a
   * title) would pay the cache's write premium for a prefix nobody reads again. Providers whose
   * servers cache an identical prefix on their own ignore it.
   */
  promptCache?: boolean;
  /** Hard output cap: `max_tokens`, or `max_completion_tokens` where an OpenAI-compatible model takes only that. Absent: the Anthropic preset's default, or the server's own. */
  maxOutputTokens?: number;
  /**
   * How much the model thinks and writes. Absent: nothing is sent and the model's own default holds. A model that
   * refuses the level is asked once more without it, and from then on without it (`capabilities().effort` is gone).
   */
  effort?: EffortLevel;
  /**
   * M3 of ADR-0141's review: runs before every round of a tool loop (`tool-loop.ts`) is sent; a throw refuses that
   * round and rejects the call — a request judged on one connection never reaches another one Settings switched to.
   */
  beforeRound?: () => void;
}

/** The settings as an HTTP provider sees them: the selected connection with its own key, never another provider's. */
export interface ConnectionSource {
  get(): { readonly llm: LlmConnection };
}

export interface LlmClient {
  /** The config id this client serves; the router never asks a client for a foreign provider. */
  readonly id: LlmProviderId;
  /** Runtime truth about what this backend supports (Settings renders a static preset copy). */
  capabilities(): LlmCapabilities;
  /**
   * Model ids the backend advertises. `override` lets Settings probe an
   * unsaved endpoint. A backend with no notion of model listing (CLI/web)
   * returns `[]`.
   */
  listModels(override?: LlmEndpoint): Promise<string[]>;
  /** Never rejects -- any failure becomes `{ ok: false, message }`. */
  testConnection(override?: LlmEndpoint): Promise<LlmConnectionTest>;
  /**
   * One round-trip (or one tool loop) returning the assistant text plus,
   * when the backend has them, a session handle and usage. Honours
   * `options.signal` for cancellation (rejecting with an `AbortError`).
   */
  chat(messages: ChatMessage[], options?: LlmChatOptions): Promise<LlmChatResult>;
}
