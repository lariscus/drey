import { describe, expect, it } from 'vitest';
import type { ChatMessage, ToolSpec } from '../../shared/llm';
import { runToolLoop, type ModelReply, type RequestRound } from './tool-loop';

/**
 * M3 of ADR-0141's review: a caller's `beforeRound` runs before every round of the tool loop goes out, and a throw
 * refuses the round — a request judged on one connection never reaches another one Settings switched to mid-call.
 */

const USER: ChatMessage[] = [{ role: 'user', content: 'question' }];
const READ: ToolSpec = { name: 'vault_read', description: 'Reads a note', parameters: { type: 'object', properties: {} } };
const toolCall: ModelReply = { text: '', toolCalls: [{ id: 'c1', type: 'function', function: { name: 'vault_read', arguments: '{}' } }], truncated: false };
const answer: ModelReply = { text: 'done', toolCalls: [], truncated: false };

function provider(): { request: RequestRound; sent: () => number } {
  const replies = [toolCall, answer];
  let count = 0;
  const request: RequestRound = () => {
    count += 1;
    return Promise.resolve(replies.shift() ?? answer);
  };
  return { request, sent: () => count };
}

describe('runToolLoop: beforeRound', () => {
  it('runs before each round', async () => {
    const { request, sent } = provider();
    const checked: number[] = [];
    const result = await runToolLoop(USER, { tools: [READ], onToolCall: async () => 'text', beforeRound: () => void checked.push(sent()) }, request);
    expect(result.text).toBe('done');
    expect(checked).toEqual([0, 1]);
  });

  it('a throw refuses the round: it is never sent and the call rejects', async () => {
    const { request, sent } = provider();
    let changed = false;
    const loop = runToolLoop(
      USER,
      {
        tools: [READ],
        onToolCall: async () => ((changed = true), 'text'),
        beforeRound: () => {
          if (changed) {
            throw new Error('route changed');
          }
        },
      },
      request,
    );
    await expect(loop).rejects.toThrow('route changed');
    expect(sent()).toBe(1);
  });
});
