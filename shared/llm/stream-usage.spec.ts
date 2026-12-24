import { describe, expect, it } from 'vitest';
import { createAnthropicEventSink, createOpenAiChunkSink } from './stream-assembly';
import { StreamUsageReader, usageOfBody } from './stream-usage';

describe('StreamUsageReader', () => {
  it('Anthropic: fresh input is already the fresh share, the cache counters sit beside it, a later value wins', () => {
    const reader = new StreamUsageReader('anthropic');
    reader.push({ type: 'message_start', message: { usage: { input_tokens: 50, output_tokens: 1, cache_read_input_tokens: 4000, cache_creation_input_tokens: 0 } } });
    reader.push({ type: 'message_delta', usage: { output_tokens: 120 } });

    expect(reader.result()).toEqual({ inputTokens: 50, outputTokens: 120, cacheReadTokens: 4000, cacheCreationTokens: 0 });
  });

  it('OpenAI-compatible: the cached share is taken out of prompt_tokens', () => {
    const reader = new StreamUsageReader('openai');
    reader.push({ choices: [{ delta: { content: 'x' } }] });
    reader.push({ choices: [], usage: { prompt_tokens: 5000, completion_tokens: 80, prompt_tokens_details: { cached_tokens: 4200 } } });

    expect(reader.result()).toEqual({ inputTokens: 800, outputTokens: 80, cacheReadTokens: 4200 });
  });

  it('a server with no cache counter reports none — and one with no counter at all reports nothing, never zeros', () => {
    const plain = new StreamUsageReader('openai');
    plain.push({ usage: { prompt_tokens: 300, completion_tokens: 10 } });
    expect(plain.result()).toEqual({ inputTokens: 300, outputTokens: 10 });

    const silent = new StreamUsageReader('openai');
    silent.push({ choices: [{ delta: { content: 'x' } }] });
    expect(silent.result()).toBeUndefined();
    expect(usageOfBody('anthropic', {})).toBeUndefined();
  });

  it('rides both stream sinks: the reply carries the counters of its stream', () => {
    const anthropic = createAnthropicEventSink();
    anthropic.push({ type: 'message_start', message: { usage: { input_tokens: 7, cache_read_input_tokens: 90 } } });
    anthropic.push({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 3 } });
    expect(anthropic.result().usage).toEqual({ inputTokens: 7, outputTokens: 3, cacheReadTokens: 90 });

    const openai = createOpenAiChunkSink();
    openai.push({ choices: [{ delta: { content: 'hi' } }] });
    expect(openai.result().usage).toBeUndefined();
  });
});
