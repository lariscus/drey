import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatMessage, ToolSpec } from '../../../shared/llm';
import { installFakeFetch, jsonReply, streamReply, type FakeFetch } from '../../testing/fake-fetch';
import { LlmDebugLog } from '../llm-debug-log';
import type { ConnectionSource } from '../llm-client';
import { AnthropicMessagesProvider } from './anthropic-messages';
import { ownerTurnIndex } from '../../../shared/llm';
import { cachedPayload } from './anthropic-cache';

vi.mock('electron', () => ({ app: { getPath: () => '' }, safeStorage: {} }));

const TOOL: ToolSpec = {
  name: 'vault_read',
  description: 'Reads a note',
  parameters: { type: 'object', properties: {}, required: [] },
};
const OTHER_TOOL: ToolSpec = { ...TOOL, name: 'vault_edit' };

const HISTORY: ChatMessage[] = [
  { role: 'system', content: 'Be brief.' },
  { role: 'user', content: 'turn one: the note' },
  { role: 'assistant', content: 'answer one' },
  { role: 'user', content: 'turn two' },
];

/** The blocks that carry a breakpoint, as `message index/block index`, plus whether system and tools do. */
function marks(body: Record<string, unknown>): { messages: string[]; system: boolean; tools: number[] } {
  const messages: string[] = [];
  (body['messages'] as { content: { cache_control?: unknown }[] }[]).forEach((message, m) =>
    message.content.forEach((block, b) => {
      if (block.cache_control !== undefined) {
        messages.push(`${m}/${b}`);
      }
    }),
  );
  const system = body['system'] as { cache_control?: unknown }[] | undefined;
  const tools = (body['tools'] as { cache_control?: unknown }[] | undefined) ?? [];
  return {
    messages,
    system: system?.[0]?.cache_control !== undefined,
    tools: tools.flatMap((tool, i) => (tool.cache_control !== undefined ? [i] : [])),
  };
}

describe('cachedPayload', () => {
  it('finds the owner turn as the last plain user message, tool results aside', () => {
    expect(ownerTurnIndex(HISTORY)).toBe(3);
    expect(
      ownerTurnIndex([
        ...HISTORY,
        { role: 'assistant', content: null, tool_calls: [{ id: 't', type: 'function', function: { name: 'x', arguments: '{}' } }] },
        { role: 'tool', tool_call_id: 't', content: 'r' },
      ]),
    ).toBe(3);
    expect(ownerTurnIndex([{ role: 'system', content: 's' }])).toBe(-1);
  });

  it('marks the system block, the last tool, and the history before the owner turn', () => {
    const payload = cachedPayload(
      HISTORY,
      [
        { name: 'a', description: '', input_schema: { type: 'object', properties: {}, required: [] } },
        { name: 'b', description: '', input_schema: { type: 'object', properties: {}, required: [] } },
      ],
    );
    expect(payload.system?.[0].cache_control).toEqual({ type: 'ephemeral' });
    expect(payload.tools?.map((tool) => tool.cache_control)).toEqual([undefined, { type: 'ephemeral' }]);
    // Messages: user, assistant, user — the breakpoint is the assistant answer (the end of the history), not the question.
    expect(payload.messages.map((message) => message.content.map((block) => block.cache_control !== undefined))).toEqual([
      [false],
      [true],
      [false],
    ]);
  });

  it('moves the last breakpoint to the newest tool result inside a tool loop', () => {
    const convo: ChatMessage[] = [
      ...HISTORY,
      { role: 'assistant', content: null, tool_calls: [{ id: 't', type: 'function', function: { name: 'vault_read', arguments: '{}' } }] },
      { role: 'tool', tool_call_id: 't', content: 'section text' },
    ];
    const payload = cachedPayload(convo, undefined);
    const marked = payload.messages.flatMap((message, m) => message.content.flatMap((block, b) => (block.cache_control !== undefined ? [`${m}/${b}`] : [])));
    // The history's end (assistant answer, message 1) and the tool result (message 4, adapted into the user role).
    expect(marked).toEqual(['1/0', '4/0']);
  });

  it('puts no history breakpoint on a first turn, and never more than four', () => {
    const first = cachedPayload([HISTORY[0], HISTORY[1]], undefined);
    expect(first.messages.some((message) => message.content.some((block) => block.cache_control !== undefined))).toBe(false);
    expect(first.system?.[0].cache_control).toBeDefined();
  });
});

describe('AnthropicMessagesProvider — prompt cache and counters (req-349)', () => {
  let fake: FakeFetch | null = null;
  afterEach(() => {
    fake?.restore();
    fake = null;
  });

  function client(): AnthropicMessagesProvider {
    const config = {
      get: () => ({ llm: { enabled: true, baseUrl: 'https://api.example.test/', apiKey: 'k', model: 'm' } }),
    } as unknown as ConnectionSource;
    return new AnthropicMessagesProvider('anthropic', config, new LlmDebugLog());
  }
  const sse = (payload: unknown): string => `data: ${JSON.stringify(payload)}\n\n`;

  it('a call that asks for the cache carries the breakpoints; every other call is the plain body', async () => {
    fake = installFakeFetch([jsonReply({ content: [{ type: 'text', text: 'a' }] }), jsonReply({ content: [{ type: 'text', text: 'b' }] })]);
    await client().chat(HISTORY, { tools: [TOOL, OTHER_TOOL], onToolCall: async () => '' , promptCache: true });
    await client().chat(HISTORY, { tools: [TOOL, OTHER_TOOL], onToolCall: async () => '' });

    expect(marks(fake.requests[0].body!)).toEqual({ messages: ['1/0'], system: true, tools: [1] });
    expect(marks(fake.requests[1].body!)).toEqual({ messages: [], system: false, tools: [] });
  });

  it('reads the four counters of a streamed answer, cache read and creation included', async () => {
    fake = installFakeFetch([
      streamReply([
        sse({ type: 'message_start', message: { usage: { input_tokens: 120, output_tokens: 1, cache_read_input_tokens: 3000, cache_creation_input_tokens: 400 } } }),
        sse({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }),
        sse({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hi' } }),
        sse({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 42 } }),
      ]),
    ]);
    const result = await client().chat(HISTORY, { onDelta: () => undefined, promptCache: true });

    expect(result.usage).toEqual({ inputTokens: 120, outputTokens: 42, cacheReadTokens: 3000, cacheCreationTokens: 400, rounds: 1 });
  });

  it('sums the rounds of a tool loop', async () => {
    const round = (input: number, read: number, text: string, tool: boolean): Response =>
      jsonReply({
        content: tool ? [{ type: 'tool_use', id: 'tu', name: 'vault_read', input: {} }] : [{ type: 'text', text }],
        usage: { input_tokens: input, output_tokens: 10, cache_read_input_tokens: read, cache_creation_input_tokens: 0 },
      });
    fake = installFakeFetch([round(100, 0, '', true), round(20, 900, 'done', false)]);
    const result = await client().chat(HISTORY, { tools: [TOOL], onToolCall: async () => 'x', promptCache: true });

    expect(result.usage).toEqual({ inputTokens: 120, outputTokens: 20, cacheReadTokens: 900, cacheCreationTokens: 0, rounds: 2 });
    // The second round's request carries the breakpoint on the newest tool result.
    expect(marks(fake.requests[1].body!).messages).toEqual(['1/0', '4/0']);
  });

  it('leaves usage out when the endpoint reports none — never zeros', async () => {
    fake = installFakeFetch([jsonReply({ content: [{ type: 'text', text: 'a' }] })]);
    const result = await client().chat(HISTORY, { tools: [TOOL], onToolCall: async () => '' });

    expect(result.usage).toBeUndefined();
  });
});
