import { describe, expect, it, vi } from 'vitest';
import { partialOf, runToolLoop, type ChatMessage, type ModelReply, type RequestRound, type ToolLoopOptions, type ToolSpec } from './index';
import { LoopRoom } from './loop-room';

const READ: ToolSpec = { name: 'read', description: '', parameters: { type: 'object', properties: {} } };
const call = (id: string): { id: string; type: 'function'; function: { name: string; arguments: string } } => ({ id, type: 'function', function: { name: 'read', arguments: '{}' } });
const asks = (...ids: string[]): ModelReply => ({ text: '', toolCalls: ids.map(call), truncated: false });
const loop = (request: RequestRound, options: Partial<ToolLoopOptions>): ReturnType<typeof runToolLoop> =>
  runToolLoop([{ role: 'user', content: 'Compare them.' }], { tools: [READ], maxToolRounds: 50, ...options }, { request, emptyReply: (message) => new Error(message) });

describe('a round that fails', () => {
  it('after tools ran says what they did on the same error', async () => {
    let round = 0;
    const failure = new Error('HTTP 500');
    const error: unknown = await loop(async () => (++round === 1 ? asks('c1') : Promise.reject(failure)), { onToolCall: async () => 'the text' }).catch((caught: unknown) => caught);
    expect(error).toBe(failure);
    expect(partialOf(error)?.toolTrace).toMatchObject([{ role: 'assistant' }, { role: 'tool', content: 'the text' }]);
  });

  it('before any tool ran has nothing to say', async () => {
    expect(partialOf(await loop(() => Promise.reject(new Error('HTTP 500')), { onToolCall: async () => '' }).catch((caught: unknown) => caught))).toBeNull();
  });
});

describe('a tool loop in a known context window', () => {
  it('asks for the answer before the window is full of short answers, which always stay, and runs nothing it could not send', async () => {
    const sent: ChatMessage[][] = [];
    const onToolCall = vi.fn(async () => 'x'.repeat(790));
    const request: RequestRound = async (convo, mode) => {
      sent.push([...convo]);
      return mode === 'closing' ? { text: 'So far.', toolCalls: [], truncated: false } : asks(`a${sent.length}`, `b${sent.length}`);
    };
    const result = await loop(request, { onToolCall, room: { contextTokens: 12_000, replyTokens: 1000 } });
    expect(result).toMatchObject({ text: 'So far.', toolBudgetExhausted: true });
    expect(onToolCall.mock.calls.length).toBeGreaterThan(20);
    expect(onToolCall.mock.calls.length).toBeLessThan(42);
    for (const convo of sent) {
      expect(JSON.stringify(convo).length / 3).toBeLessThan(11_500);
    }
    expect(result.toolTrace?.at(-1)?.content).toMatch(/context window is full/);
  });

  it('believes the count of the endpoint over its own', async () => {
    let round = 0;
    const request: RequestRound = async (_convo, mode) => (mode === 'closing' ? { text: 'So far.', toolCalls: [], truncated: false } : { ...asks(`c${++round}`), usage: { inputTokens: 1000, cacheReadTokens: 9990 } });
    expect(await loop(request, { onToolCall: async () => 'x'.repeat(300), room: { contextTokens: 12_000, replyTokens: 1000 } })).toMatchObject({ toolBudgetExhausted: true });
    expect(round).toBe(1);
  });

  it('leaves out an answer whose pictures do not fit, and the pictures with it', async () => {
    const sent: ChatMessage[][] = [];
    const request: RequestRound = async (convo, mode) => {
      sent.push([...convo]);
      return mode === 'closing' ? { text: 'So far.', toolCalls: [], truncated: false } : asks('a', 'b', 'c', 'd');
    };
    const picture = { kind: 'image' as const, mediaType: 'image/jpeg', base64: 'QUJD' };
    const result = await loop(request, { onToolCall: async () => ({ text: 'Shown.', pictures: [picture] }), room: { contextTokens: 9_000, replyTokens: 1000 } });
    expect(result.toolTrace?.map(({ content }) => content).slice(1)).toEqual(['Shown.', 'Shown.', 'Shown.', expect.stringContaining('left out')]);
    expect(sent.at(-1)?.flatMap(({ pictures = [] }) => pictures)).toHaveLength(3);
  });

  it('is not looked at where it is not known', async () => {
    let round = 0;
    const request: RequestRound = async () => (++round < 9 ? asks(`c${round}`) : { text: 'All read.', toolCalls: [], truncated: false });
    expect((await loop(request, { onToolCall: async () => 'x'.repeat(20_000) })).toolBudgetExhausted).toBeUndefined();
  });
});

describe('the pictures a call carries', () => {
  it('count before the endpoint has counted', () => {
    const room = (pictures: number): LoopRoom => new LoopRoom({ contextTokens: 100_000, replyTokens: 1000, pictures }, [{ role: 'user', content: 'What is on them?' }], {});
    const answer = 'x'.repeat(30_000);
    expect(room(0).take(call('a'), answer)).toBe(answer);
    expect(room(39).take(call('a'), answer)).not.toBe(answer);
  });
});
