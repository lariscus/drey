import { describe, expect, it } from 'vitest';
import type { ToolCallEvent, ToolSpec } from './llm';
import { resultHeadOf, runToolLoop, type ToolLoopPort } from './tool-loop';

describe('the tools of a loop', () => {
  it('can grow while it runs: one that comes with an answer is called in the next round', async () => {
    const spec = (name: string): ToolSpec => ({ name, description: '.', parameters: { type: 'object', properties: {} } });
    const tools = [spec('guide')];
    const order = ['guide', 'later'];
    const ran: string[] = [];
    const port: ToolLoopPort = {
      request: async () => ({ text: '', toolCalls: order.length === 0 ? [] : [{ id: order[0]!, type: 'function', function: { name: order.shift()!, arguments: '{}' } }], truncated: false }),
      emptyReply: () => new Error('done'),
    };
    await runToolLoop([{ role: 'user', content: 'go' }], { tools, onToolCall: async (name) => (ran.push(name), name === 'guide' && tools.push(spec('later')), 'ok') }, port).catch(() => undefined);
    expect(ran).toEqual(['guide', 'later']);
  });
});

/** req-777: the loop's `end` event carries the head of the result exactly as the model received it. */
describe('the head of a tool result (req-777)', () => {
  it('is the first non-empty line, trimmed and clipped to 200', () => {
    expect(resultHeadOf('\n\n  # Title  \nbody')).toBe('# Title');
    expect(resultHeadOf('')).toBe('');
    expect(resultHeadOf('y'.repeat(300))).toBe(`${'y'.repeat(199)}…`);
  });

  it("rides on the loop's end event, after the result's cap", async () => {
    const events: ToolCallEvent[] = [];
    let round = 0;
    const port: ToolLoopPort = {
      request: async () => (round++ === 0 ? { text: '', toolCalls: [{ id: 't1', type: 'function', function: { name: 'read', arguments: '{}' } }], truncated: false } : { text: 'done', toolCalls: [], truncated: false }),
      emptyReply: (message) => new Error(message),
    };
    await runToolLoop([{ role: 'user', content: 'go' }], {
      tools: [{ name: 'read', description: 'Read.', parameters: { type: 'object', properties: {} } }],
      onToolCall: async () => 'Error: denied by the read deny list.\nmore',
      onToolEvent: (event) => events.push(event),
    }, port);
    expect(events.map((event) => [event.phase, event.ok, event.resultHead])).toEqual([
      ['start', undefined, undefined],
      ['end', false, 'Error: denied by the read deny list.'],
    ]);
  });
});
