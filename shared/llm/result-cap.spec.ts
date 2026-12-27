import { describe, expect, it, vi } from 'vitest';
import { resultCharsFor, runToolLoop, untrustedResult, type ChatMessage, type ToolLoopOptions, type ToolSpec } from './index';

const READ: ToolSpec = { name: 'read', description: '', parameters: { type: 'object', properties: {} }, again: true };
const WINDOW = 200_000;

/** What one call of `read` leaves with the model, with `history` before it. */
async function answerOf(result: string, options: Partial<ToolLoopOptions>, history: readonly ChatMessage[] = []): Promise<string> {
  let sent: readonly ChatMessage[] = [];
  await runToolLoop([...history, { role: 'user', content: 'Read it.' }], { tools: [READ], onToolCall: async () => result, ...options }, {
    emptyReply: (message) => new Error(message),
    request: async (convo) => {
      const isFirst = sent.length === 0;
      sent = [...convo];
      return isFirst ? { text: '', truncated: false, toolCalls: [{ id: 'c', type: 'function', function: { name: 'read', arguments: '{}' } }] } : { text: 'Read.', truncated: false, toolCalls: [] };
    },
  });
  return sent.at(-1)?.content ?? '';
}

describe('how long a tool result may be', () => {
  const room = { contextTokens: WINDOW, replyTokens: 16_000 };

  it('is the share of a known window, and a cautious number where none is known', async () => {
    const text = 'x'.repeat(150_000);
    expect(await answerOf(text, { room })).toBe(text);
    expect((await answerOf(text, {})).length).toBeLessThanOrEqual(20_000);
    expect([resultCharsFor(null), resultCharsFor(8_000), resultCharsFor(WINDOW)]).toEqual([20_000, 20_000, 200_000]);
  });

  it('is what still fits in a full window: the head, and a line that says so', async () => {
    const onCleared = vi.fn();
    const history: ChatMessage[] = [{ role: 'user', content: 'w'.repeat(450_000) }];
    const answer = await answerOf('x'.repeat(190_000), { room, onCleared }, history);
    expect(answer).toMatch(/^x{20000,}\n\[… cut after \d+ of 190000 characters/);
    expect(answer.length).toBeLessThan(110_000);
    // Nothing may count as read whole that did not arrive whole.
    expect(onCleared).toHaveBeenCalledWith(expect.objectContaining({ call: expect.objectContaining({ id: 'c' }) }));
  });

  it('closes the block of others’ text when it cuts through one', async () => {
    const history: ChatMessage[] = [{ role: 'user', content: 'w'.repeat(450_000) }];
    const answer = await answerOf(untrustedResult('repo', 'a.ts', 'x'.repeat(190_000), WINDOW), { room }, history);
    expect(answer).toMatch(/<\/untrusted>\n\[… cut after/);
  });
});
