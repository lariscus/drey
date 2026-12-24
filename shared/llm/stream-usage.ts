/**
 * The token counters of a streamed reply (req-349), both dialects. Anthropic
 * reports them in `message_start.message.usage` and `message_delta.usage`, an
 * OpenAI-compatible server in the last chunk's `usage` (only when the request
 * asked for it: `stream_options.include_usage`) — each with its own names and
 * its own idea of what "input" holds. The reader reduces both to one
 * {@link LlmUsage}: fresh input, output, cache read, cache creation.
 *
 * Counters are cumulative inside one stream, so a later value replaces an
 * earlier one. A stream that carries no counter yields `undefined` — an
 * honest "the provider reported nothing", never a 0. (The Crew chat bridge
 * has its own reader.)
 */
import type { LlmUsage } from './llm';

type Seen = {
  input?: number;
  output?: number;
  cacheRead?: number;
  cacheCreation?: number;
  promptTotal?: number;
};

function count(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.round(value)
    : undefined;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** Anthropic: `input_tokens` is already the fresh share; the cache counters sit beside it. */
export function anthropicCounters(payload: unknown): Seen {
  const object = record(payload);
  if (object === null) {
    return {};
  }
  const usage = record(
    object['type'] === 'message_start' ? record(object['message'])?.['usage'] : object['usage'],
  );
  if (usage === null) {
    return {};
  }
  return {
    input: count(usage['input_tokens']),
    output: count(usage['output_tokens']),
    cacheRead: count(usage['cache_read_input_tokens']),
    cacheCreation: count(usage['cache_creation_input_tokens']),
  };
}

/** OpenAI-compatible: `prompt_tokens` holds the cached share too; the details name it. */
export function openAiCounters(payload: unknown): Seen {
  const object = record(payload);
  const usage = object === null ? null : record(object['usage']);
  if (usage === null) {
    return {};
  }
  const details = record(usage['prompt_tokens_details']);
  return {
    promptTotal: count(usage['prompt_tokens']),
    output: count(usage['completion_tokens']),
    cacheRead: count(details?.['cached_tokens']) ?? count(usage['prompt_cache_hit_tokens']),
    cacheCreation: count(details?.['cache_write_tokens']),
  };
}

/** The usage a non-streamed reply's `usage` object holds (Anthropic or OpenAI shape alike). */
export function usageOfBody(dialect: 'anthropic' | 'openai', body: unknown): LlmUsage | undefined {
  const reader = new StreamUsageReader(dialect);
  reader.push(dialect === 'anthropic' ? { usage: record(body)?.['usage'] } : body);
  return reader.result();
}

export class StreamUsageReader {
  private readonly seen: Seen = {};

  constructor(private readonly dialect: 'anthropic' | 'openai') {}

  /** One parsed event payload of the stream. */
  push(payload: unknown): void {
    const found =
      this.dialect === 'anthropic' ? anthropicCounters(payload) : openAiCounters(payload);
    for (const [key, value] of Object.entries(found) as [keyof Seen, number | undefined][]) {
      if (value !== undefined) {
        this.seen[key] = value;
      }
    }
  }

  /** The stream's usage; `undefined` when it carried no counter. */
  result(): LlmUsage | undefined {
    const { input, output, cacheRead, cacheCreation, promptTotal } = this.seen;
    if (
      input === undefined &&
      output === undefined &&
      cacheRead === undefined &&
      cacheCreation === undefined &&
      promptTotal === undefined
    ) {
      return undefined;
    }
    const cached = cacheRead ?? 0;
    const created = cacheCreation ?? 0;
    return {
      inputTokens: input ?? Math.max(0, (promptTotal ?? 0) - cached - created),
      ...(output !== undefined ? { outputTokens: output } : {}),
      // The cache counters appear only where the server sent them (Anthropic sends them with 0
      // too): a provider that names no cache gets no "cache read 0" it never reported.
      ...(cacheRead !== undefined ? { cacheReadTokens: cached } : {}),
      ...(cacheCreation !== undefined ? { cacheCreationTokens: created } : {}),
    };
  }
}
