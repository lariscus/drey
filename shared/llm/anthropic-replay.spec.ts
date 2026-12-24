import { describe, expect, it } from 'vitest';
import { flattenMessages, toAnthropicMessages } from './adapters';
import type { ChatMessage } from './llm';
import { createAnthropicEventSink } from './stream-assembly';
import { runToolLoop, type ModelReply, type ToolLoopPort } from './tool-loop';

/** req-947: the Anthropic thinking blocks, from the stream to the next tool round, unchanged and in order. */

const start = (index: number, block: Record<string, unknown>) => ({ type: 'content_block_start', index, content_block: block });
const delta = (index: number, value: Record<string, unknown>) => ({ type: 'content_block_delta', index, delta: value });

/** A good reply: thinking (signed), redacted, text, a call, an omitted thinking between two calls, a second call. */
const GOOD: readonly unknown[] = [
  start(0, { type: 'thinking', thinking: '', signature: '' }),
  delta(0, { type: 'thinking_delta', thinking: 'Look it ' }),
  delta(0, { type: 'thinking_delta', thinking: 'up.' }),
  delta(0, { type: 'signature_delta', signature: 'c2ln' }),
  start(1, { type: 'redacted_thinking', data: 'enc==' }),
  start(2, { type: 'text', text: '' }),
  delta(2, { type: 'text_delta', text: 'Reading.' }),
  start(3, { type: 'tool_use', id: 'toolu_a', name: 'vault_read', input: {} }),
  delta(3, { type: 'input_json_delta', partial_json: '{"path":"a.md"}' }),
  start(4, { type: 'thinking', thinking: '', signature: '' }),
  delta(4, { type: 'signature_delta', signature: 'c2ln2' }),
  start(5, { type: 'tool_use', id: 'toolu_b', name: 'vault_read', input: {} }),
];

function sinkOf(payloads: readonly unknown[], keepThinking = true): ReturnType<ReturnType<typeof createAnthropicEventSink>['result']> {
  const sink = createAnthropicEventSink({ keepThinking });
  for (const payload of payloads) {
    sink.push(payload);
  }
  return sink.result();
}

describe('the Anthropic sink keeps the thinking blocks (req-947)', () => {
  it('assembles thinking and signature deltas, carries a redacted block opaque and keeps the order', () => {
    const reasoning: string[] = [];
    const sink = createAnthropicEventSink({ keepThinking: true, onReasoning: (text) => reasoning.push(text) });
    GOOD.forEach((payload) => sink.push(payload));
    const result = sink.result();
    expect(reasoning).toEqual(['Look it ', 'up.']);
    expect(result.text).toBe('Reading.');
    expect(result.replay).toEqual([
      { type: 'thinking', thinking: 'Look it up.', signature: 'c2ln' },
      { type: 'redacted_thinking', data: 'enc==' },
      { type: 'text', text: 'Reading.' },
      { type: 'tool_use', id: 'toolu_a', name: 'vault_read', input: { path: 'a.md' } },
      // An omitted (empty) thinking block between two calls goes back too: it carries a signature.
      { type: 'thinking', thinking: '', signature: 'c2ln2' },
      // A call whose input never streamed: the API's own `{}`.
      { type: 'tool_use', id: 'toolu_b', name: 'vault_read', input: {} },
    ]);
  });

  it('keeps nothing unless asked, and the rest of the result is the same either way', () => {
    const kept = sinkOf(GOOD);
    const plain = sinkOf(GOOD, false);
    expect('replay' in plain).toBe(false);
    const { replay: _replay, ...rest } = kept;
    expect(rest).toEqual(plain);
  });

  // All or nothing — a reply with any block that cannot go back exactly has no replay, and says why in fixed words.
  const broken: readonly (readonly [string, readonly unknown[], string])[] = [
    ['an unsigned thinking block', [start(0, { type: 'thinking', thinking: '' }), delta(0, { type: 'thinking_delta', thinking: 'x' }), ...GOOD.map((p) => shift(p, 1))], 'unsigned thinking'],
    ['a redacted block without data', [start(0, { type: 'redacted_thinking' }), ...GOOD.map((p) => shift(p, 1))], 'redacted thinking without data'],
    ['a block type this app does not know', [...GOOD, start(6, { type: 'server_tool_use', id: 's', name: 'web_search' })], 'an unknown block type'],
    ['tool input that is not JSON', [...GOOD, delta(5, { type: 'input_json_delta', partial_json: 'not json' })], 'tool input that is not a JSON object'],
    ['tool input that is not an object', [...GOOD, delta(5, { type: 'input_json_delta', partial_json: '[1]' })], 'tool input that is not a JSON object'],
    ['an empty text block', [...GOOD, start(6, { type: 'text', text: '' })], 'a blank text block'],
    ['a whitespace-only text block between kept blocks', [...GOOD.slice(0, 4), start(9, { type: 'text', text: ' \n' }), ...GOOD.slice(4)], 'a blank text block'],
    ['a delta of another kind at a thinking block', [...GOOD, delta(0, { type: 'text_delta', text: 'x' })], 'a delta of another kind at one block'],
    ['a second start at one index', [...GOOD, start(3, { type: 'text', text: 'again' })], 'a second start at one block'],
    ['an unknown delta type at a recorded block', [...GOOD, delta(2, { type: 'citations_delta', citation: { cited_text: 'x' } })], 'an unknown delta type'],
    ['a delta without a type at a recorded block', [...GOOD, delta(0, { thinking: 'x' })], 'an unknown delta type'],
  ];
  for (const [what, payloads, reason] of broken) {
    it(`no replay at all for ${what}`, () => {
      const result = sinkOf(payloads);
      expect(result.replay).toBeUndefined();
      expect(result.replayDropped).toBe(reason);
    });
  }

  it('no replay and no drop reason without any thinking block; an unknown delta at an index never started is ignored', () => {
    const plain = sinkOf([start(0, { type: 'text', text: 'Hi' }), delta(0, { type: 'citations_delta' })]);
    expect('replay' in plain || 'replayDropped' in plain).toBe(false);
    expect(sinkOf([...GOOD, delta(7, { type: 'some_future_delta' })]).replay).toHaveLength(6);
  });

  it('the drop reason carries none of the reply text', () => {
    const reason = sinkOf([start(0, { type: 'thinking', thinking: 'secret plan' }), start(1, { type: 'text', text: '  ' })]).replayDropped!;
    expect(reason).not.toContain('secret');
  });

  it('without keepThinking the sink reads an old-style stream as before: a thinking delta without its start, then text at the same index', () => {
    const reasoning: string[] = [];
    const sink = createAnthropicEventSink({ onReasoning: (text) => reasoning.push(text) });
    sink.push({ type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'hm' } });
    expect(sink.push({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hello' } })).toBe('Hello');
    sink.push(delta(0, { type: 'text_delta', text: ' there' }));
    expect(sink.result()).toMatchObject({ text: 'Hello there', reasoning: 'hm', toolCalls: [] });
    expect(reasoning).toEqual(['hm']);
  });
});

/** The same event, its index moved by `by`. */
function shift(payload: unknown, by: number): unknown {
  const event = payload as { index?: number };
  return typeof event.index === 'number' ? { ...event, index: event.index + by } : payload;
}

describe('the adapter sends a replayed turn verbatim (req-947)', () => {
  const turn: ChatMessage = {
    role: 'assistant',
    content: 'rebuilt text',
    tool_calls: [{ id: 'toolu_a', type: 'function', function: { name: 'vault_read', arguments: '{"path":"a.md"}' } }],
    replay_content: [
      { type: 'thinking', thinking: 't', signature: 's' },
      { type: 'tool_use', id: 'toolu_a', name: 'vault_read', input: { path: 'a.md' } },
    ],
  };

  it('in place of the rebuilt turn; the tool result follows as before', () => {
    const { messages } = toAnthropicMessages([{ role: 'user', content: 'go' }, turn, { role: 'tool', tool_call_id: 'toolu_a', content: 'r' }]);
    expect(messages[1]).toEqual({ role: 'assistant', content: turn.replay_content });
    expect(messages[2]?.content[0]).toMatchObject({ type: 'tool_result', tool_use_id: 'toolu_a' });
  });

  it('the CLI flattening ignores it', () => {
    expect(flattenMessages([turn])).toBe(flattenMessages([{ ...turn, replay_content: undefined }]));
  });
});

describe('the tool loop carries the replay to the next round (req-947)', () => {
  const replay = [
    { type: 'thinking' as const, thinking: 't', signature: 's' },
    { type: 'tool_use' as const, id: 'c1', name: 'echo', input: {} },
  ];
  const tools = [{ name: 'echo', description: 'Echo.', parameters: { type: 'object' as const, properties: {} } }];

  async function rounds(first: ModelReply): Promise<ChatMessage[][]> {
    const seen: ChatMessage[][] = [];
    const replies: ModelReply[] = [first, { text: 'done', toolCalls: [], truncated: false }];
    const port: ToolLoopPort = {
      request: async (convo) => {
        seen.push([...convo]);
        return replies[seen.length - 1]!;
      },
      emptyReply: (message) => new Error(message),
    };
    await runToolLoop([{ role: 'user', content: 'go' }], { tools, onToolCall: async () => 'ok' }, port);
    return seen;
  }

  it('on the assistant turn of a native call round', async () => {
    const seen = await rounds({ text: '', toolCalls: [{ id: 'c1', type: 'function', function: { name: 'echo', arguments: '{}' } }], truncated: false, replay });
    expect(seen[1]?.find((message) => message.role === 'assistant')?.replay_content).toEqual(replay);
  });

  it('not when the calls were read from the text (the blocks no longer describe the turn)', async () => {
    const seen = await rounds({ text: '<tool_call>{"name": "echo", "arguments": {}}</tool_call>', toolCalls: [], truncated: false, replay });
    const assistant = seen[1]?.find((message) => message.role === 'assistant');
    expect(assistant?.tool_calls?.[0]?.function.name).toBe('echo');
    expect(assistant?.replay_content).toBeUndefined();
  });
});
