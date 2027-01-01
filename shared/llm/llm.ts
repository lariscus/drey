/**
 * Shared LLM plumbing used by both the classifier
 * and the chat Ask mode -- the message shape
 * for the OpenAI-compatible `/chat/completions` call, the provider-neutral
 * result/tool/capability shapes behind the `LlmClient` abstraction
 * (ADR-0047), and a tolerant JSON extractor.
 *
 * Pure, no I/O: the providers in `electron/llm/providers/` do the HTTP
 * (and the spawning), this file only shapes requests and picks apart
 * replies, so the Vitest suite covers the fragile part (`electron/` is a
 * thin sequencer). Must stay free of `shared/ipc-api.ts`
 * imports -- that file type-imports this one.
 */

import type { EffortLevel, EffortUse } from './effort';

/** Anthropic's stop reason for an answer the model's context window ended. */
export const CONTEXT_FULL = 'model_context_window_exceeded';

/** An OpenAI-style tool call the model asked for. */
export interface ChatToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

/**
 * One message in an OpenAI-compatible chat request. `content` is `null`
 * on an assistant turn that only carries `tool_calls`; a `tool` turn
 * carries the tool's result plus the `tool_call_id` it answers.
 */
export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: ChatToolCall[];
  tool_call_id?: string;
  /**
   * req-947: an assistant turn of the tool loop exactly as the Anthropic API returned it — its thinking blocks with
   * their signatures, text and tool_use in the order they came. The Anthropic adapter sends it back verbatim in
   * place of rebuilding the turn from `content` and `tool_calls`; every other dialect drops it. Set only by the tool
   * loop on a round that asked for the thinking, kept in memory for the loop's rounds, never persisted.
   */
  replay_content?: readonly AnthropicReplayBlock[];
  /** Only on the message the tool loop adds after a round whose tools showed pictures (`tool-pictures.ts`); never persisted. */
  pictures?: readonly ChatAttachment[];
}

/** req-947: one block of an Anthropic assistant reply, in its wire shape, as it is sent back unchanged. */
export type AnthropicReplayBlock =
  | { type: 'thinking'; thinking: string; signature: string }
  | { type: 'redacted_thinking'; data: string }
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> };

/*
 * Provider-neutral shapes (ADR-0047). `ChatMessage` above stays the
 * canonical internal message format -- OpenAI-shaped, because it is the
 * native dialect of the largest provider family and the currency on both
 * sides of the plugin IPC; the Anthropic conversion is a pure adapter in
 * `electron/llm/providers/tool-adapters.ts`. These types describe
 * everything that travels AROUND the messages: tools, attachments, and
 * what comes back.
 */

/** JSON-Schema object describing a tool's parameters. The vault tool defs already conform. */
export interface ToolParameters {
  type: 'object';
  properties: Record<string, unknown>;
  required?: string[];
}

/**
 * Canonical tool description handed to `chat()`. OpenAI's wire format is a
 * thin wrapper around exactly this; Anthropic renames `parameters` to
 * `input_schema`; CLI providers render it as text (or ignore it -- they
 * declare `tools: false`). MCP tools arrive namespaced:
 * `mcp__<serverId>__<toolName>`.
 */
export interface ToolSpec {
  name: string;
  description: string;
  parameters: ToolParameters;
  /**
   * The same call brings the answer again and does nothing else: once a long conversation fills the model's window, a
   * line that says so may stand in place of an old answer (`short-results.ts`). Absent: the beginning of the answer
   * stays, and nothing tells the model to repeat the call. Never sent to a provider. `later`: the answer is an
   * instruction for the one that runs, so it stays whole there and may give way only in later ones.
   */
  again?: true | 'later';
}

/**
 * A picture or a PDF attached to the outgoing user turn, already resolved to bytes
 * by the caller (providers stay vault-ignorant: they embed what they are
 * given and never touch the file system). The chat note references the
 * source file by path separately -- this shape is wire-only.
 */
export interface ChatAttachment {
  /** SDK 1.273: `pdf`, only to a model with `LlmCapabilities.pdfAttachments`. */
  kind: 'image' | 'pdf';
  /** `image/png` | `image/jpeg` | `image/webp` | `image/gif`, `application/pdf` for a PDF. */
  mediaType: string;
  /** Raw file bytes, base64-encoded. */
  base64: string;
}

/** Token accounting, opportunistically filled by the provider when its API reports usage. */
export interface LlmUsage {
  /** Fresh input only: what was neither read from nor written to the prompt cache. */
  inputTokens?: number;
  outputTokens?: number;
  /** Prompt tokens served from the cache (req-349); absent where the provider reports no cache. */
  cacheReadTokens?: number;
  /** Prompt tokens written to the cache by this call. */
  cacheCreationTokens?: number;
  /** Requests the call made: one per round of a tool loop. */
  rounds?: number;
}

/**
 * What a completed `chat()` returns. `text` is `''` when the model
 * returned nothing usable (the old plain-string contract, kept).
 * `sessionRef` carries a provider-side conversation handle (Claude Code's
 * session id) out of the call; passing it back via
 * `options.sessionRef` continues that conversation instead of replaying
 * history. `usage` feeds future context-window policy. `toolTrace` holds
 * the `assistant(tool_calls)` / `tool(result)` messages the provider's
 * tool loop generated, in order — the chat note persists them as
 * `drey-tool` lines so a follow-up can replay the whole exchange
 * (bug-10(b)); providers without a Drey-side loop (the CLIs) omit it.
 */
export interface LlmChatResult {
  text: string;
  /**
   * The model's own reasoning of this call — OpenAI-compatible
   * `reasoning_content` / `reasoning`, Anthropic thinking — when the
   * endpoint sent any. For display and the chat note only: it is never
   * part of `text` and never replayed to the model.
   */
  reasoning?: string;
  sessionRef?: string;
  usage?: LlmUsage;
  toolTrace?: readonly ChatMessage[];
  /**
   * The endpoint refused the request while tools were attached and the
   * call went through without them (ADR-0071): the model never saw the
   * tools, whatever the system prompt said about them.
   */
  toolsDropped?: boolean;
  /** The round budget ran out; `text` comes from the closing round that was asked to answer without tools. */
  toolBudgetExhausted?: boolean;
  /** SDK 1.202: the reply reached the output limit, so `text` ends early. */
  truncated?: boolean;
  /** SDK 1.211: what ended it early was the model's context window, not the output limit. */
  contextFull?: true;
  /** SDK 1.296: the model's context window, where the provider names it: an agent program that keeps the conversation itself. */
  contextWindow?: number;
}

/**
 * One step of a running tool loop, for a caller that shows progress
 * (ADR-0071): `start` before a tool runs, `end` with whether it
 * succeeded. `id` pairs the two.
 */
export interface ToolCallEvent {
  phase: 'start' | 'end';
  id: string;
  name: string;
  argsJson: string;
  /** `end` only: `false` when the result is an error text. */
  ok?: boolean;
  /**
   * `end` only (req-777): the head of the result exactly as the model received it — its first non-empty
   * line, at most {@link TOOL_RESULT_HEAD_MAX} characters. Never more than the model saw: a read the deny
   * list or the turn's vaults withheld is already the `Error: …` text here.
   */
  resultHead?: string;
}

/** req-777: the longest head of a tool result a {@link ToolCallEvent} carries. */
export const TOOL_RESULT_HEAD_MAX = 200;

/**
 * What a provider can and cannot do. Providers DECLARE their gaps instead
 * of the interface growing per-provider flags; callers degrade by
 * capability (e.g. tools are not offered to a provider with
 * `tools: false`).
 */
export interface LlmCapabilities {
  /** `options.tools` is honoured -- Drey runs the tool loop. */
  readonly tools: boolean;
  /** `onDelta` fires incrementally (non-streamers still call it once). */
  readonly streaming: boolean;
  /** `options.sessionRef` is honoured and the result carries `sessionRef`. */
  readonly sessions: boolean;
  /** `listModels()` talks to a real endpoint (CLI/web providers: `false`). */
  readonly modelListing: boolean;
  /** `options.attachments` images are sent as vision content parts. */
  readonly imageAttachments: boolean;
  /** How `options.effort` is taken for the model of Settings; absent: the provider or that model takes none. */
  readonly effort?: EffortUse;
  /** SDK 1.273: a PDF among `options.attachments` is sent as the file it is. */
  readonly pdfAttachments?: true;
  /** SDK 1.273: the only levels the model takes; absent: all, where `effort` says that it takes one. */
  readonly efforts?: readonly EffortLevel[];
  /** SDK 1.273: why the model takes no level, for the user. */
  readonly noEffort?: string;
}

/** SDK 1.273 (ADR-0211): a model a plugin brings, as the list of models shows it. */
export interface PluginModelRow {
  /** For `llm.chooseModel`. */
  readonly id: string;
  /** `Sonnet 5.5 · Claude Code`. */
  readonly name: string;
  readonly account?: string;
  /** Why it cannot be used now. */
  readonly unavailable?: string;
  /** Why it cannot do something; a key that is absent: it can. */
  readonly cannot: Readonly<Partial<Record<'tools' | 'pictures' | 'pdfs', string>>>;
}

/**
 * What a model picker needs from the ACTIVE provider (ADR-0047): identity,
 * listing capability, best-effort model list. The plugin-API facade
 * (`api.llm.listModels`) resolves one of these -- it never rejects, a
 * failed listing attempt lands in `error` so a picker can fall back to
 * hand-entry instead of surfacing a rejection.
 */
export interface LlmModelListing {
  /** The active provider preset's display label, e.g. "LM Studio (local)". */
  readonly providerLabel: string;
  /** Whether the provider talks to a real listing endpoint (CLI/web: `false`). */
  readonly modelListing: boolean;
  /** Listed ids; empty when none or unavailable -- the id stays hand-enterable. */
  readonly models: readonly string[];
  /** Why a listing attempt failed (unreachable `/models`, bad key); `null` otherwise. */
  readonly error: string | null;
  /** SDK 1.273 (ADR-0211): the models plugins bring, whichever provider is active, and a chosen one whose plugin is not there. */
  readonly pluginModels?: readonly PluginModelRow[];
}

/**
 * Small local models occasionally wrap their JSON in a ```json fence or
 * surround it with a sentence of prose, even when told not to. This pulls
 * out the first balanced top-level `{...}` object and returns it, or
 * `null` when there is nothing parseable. It does NOT `JSON.parse` -- the
 * caller does, so it can validate the shape it expects.
 */
export function extractJsonObject(reply: string): string | null {
  if (!reply) {
    return null;
  }
  const start = reply.indexOf('{');
  if (start === -1) {
    return null;
  }

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < reply.length; i++) {
    const ch = reply[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return reply.slice(start, i + 1);
      }
    }
  }
  return null;
}

/** `extractJsonObject` + `JSON.parse`, returning `null` on any failure. */
export function parseJsonObject(reply: string): Record<string, unknown> | null {
  const raw = extractJsonObject(reply);
  if (raw === null) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
