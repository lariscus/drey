import { describe, expect, it, vi } from 'vitest';
import { runToolLoop, type ChatMessage, type ModelReply, type ToolLoopOptions, type ToolSpec } from './index';

const spec = (name: string, again: boolean): ToolSpec => ({ name, description: '', parameters: { type: 'object', properties: { path: { type: 'string' } } }, ...(again ? { again: true } : {}) });
const TOOLS = [spec('read', true), spec('press', false)];
const asks = (name: string, ...paths: string[]): ModelReply => ({ text: '', truncated: false, toolCalls: paths.map((path) => ({ id: `id-${path}`, type: 'function', function: { name, arguments: JSON.stringify({ path }) } })) });
const DONE: ModelReply = { text: 'Compared.', toolCalls: [], truncated: false };

/** A model that makes `rounds` calls of `name` and then answers; what it was sent each round. */
async function run(rounds: number, options: Partial<ToolLoopOptions> = {}, { name = 'read', history = [] as readonly ChatMessage[], reply = {} as Partial<ModelReply> } = {}) {
  const sent: ChatMessage[][] = [];
  const result = await runToolLoop([...history, { role: 'user', content: 'Compare them all.' }], { tools: TOOLS, maxToolRounds: 50, onToolCall: async (_name, args) => `${args}\n${'x'.repeat(3000)}`, room: { contextTokens: 12_000, replyTokens: 1000 }, ...options }, {
    emptyReply: (message) => new Error(message),
    request: async (convo, mode) => {
      sent.push([...convo]);
      return mode === 'closing' || sent.length > rounds ? DONE : { ...asks(name, `n${sent.length}.md`), ...reply };
    },
  });
  return { sent, result };
}
const contents = (messages: readonly ChatMessage[]): readonly string[] => messages.flatMap(({ role, content }) => (role === 'tool' ? [content ?? ''] : []));

describe('the rounds of one answer in a known window (req-608)', () => {
  it('go on where the window ended them before: the oldest answers go, the newest stay whole', async () => {
    const { sent, result } = await run(30);
    expect(result).toMatchObject({ text: 'Compared.' });
    expect(result.toolBudgetExhausted).toBeUndefined();
    const last = contents(sent.at(-1)!);
    expect(last).toHaveLength(30);
    expect(last[0]).toBe('[Left out to save room: what read {"path":"n1.md"} answered. Call it again if you need it.]');
    expect(last.at(-1)).toHaveLength(3000 + '{"path":"n30.md"}\n'.length);
    for (const convo of sent) {
      expect(JSON.stringify(convo).length / 3).toBeLessThan(11_000);
    }
  });

  it('change the beginning seldom', async () => {
    const { sent } = await run(30);
    const changed = sent.slice(1).filter((convo, at) => JSON.stringify(convo.slice(0, sent[at]!.length)) !== JSON.stringify(sent[at]));
    expect(changed.length).toBeGreaterThan(0);
    expect(changed.length).toBeLessThanOrEqual(12);
  });

  it('are kept whole for the chat, whatever was sent', async () => {
    const { result } = await run(30);
    expect(contents(result.toolTrace ?? []).every((content) => content.length > 3000)).toBe(true);
  });

  it('take results of earlier turns first', async () => {
    const history: ChatMessage[] = [{ role: 'user', content: 'Before.' }, { role: 'assistant', content: null, tool_calls: asks('read', 'old.md').toolCalls }, { role: 'tool', tool_call_id: 'id-old.md', content: 'o'.repeat(12_000) }, { role: 'assistant', content: 'w'.repeat(3000) }];
    const { sent } = await run(5, {}, { history });
    expect(contents(sent.at(-1)!)[0]).toMatch(/^\[Left out to save room: what read \{"path":"old\.md"\}/);
    expect(contents(sent.at(-1)!)[1]).toHaveLength(3018 - 1);
    expect(sent.at(-1)![3]).toEqual(history[3]);
    expect(history[2]!.content).toHaveLength(12_000);
  });

  it('do not tell the model to repeat what does something', async () => {
    const { sent } = await run(30, {}, { name: 'press' });
    const first = contents(sent.at(-1)!)[0]!;
    expect(first).toMatch(/^\{"path":"n1\.md"\}\nx{400}/);
    expect(first).not.toMatch(/again/);
  });

  it('let old pictures go too', async () => {
    const picture = { kind: 'image' as const, mediaType: 'image/jpeg', base64: 'QUJD' };
    const { sent, result } = await run(12, { onToolCall: async () => ({ text: 'Shown.', pictures: [picture] }) });
    expect(result.toolBudgetExhausted).toBeUndefined();
    const shown = sent.at(-1)!.flatMap(({ pictures = [] }) => pictures);
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.length).toBeLessThan(4);
  });

  it('believe the count of the endpoint, and leave the tools of the running round alone', async () => {
    const { sent } = await run(3, {}, { reply: { usage: { inputTokens: 9000, outputTokens: 10 } } });
    expect(contents(sent[1]!)[0]).toMatch(/x$/);
    expect(contents(sent[2]!).map((content) => content.startsWith('[Left out'))).toEqual([true, false]);
  });

  it('end as before where the thinking goes back with its signature', async () => {
    const { sent, result } = await run(30, {}, { reply: { replay: [{ type: 'thinking', thinking: 'a', signature: 's' }] } });
    expect(result.toolBudgetExhausted).toBe(true);
    expect(contents(sent.at(-1)!).some((content) => content.startsWith('[Left out'))).toBe(false);
  });

  it('are not touched in a window that is not known', async () => {
    const onToolCall = vi.fn(async () => 'x'.repeat(20_000));
    const { sent } = await run(40, { onToolCall, room: undefined });
    expect(contents(sent.at(-1)!).every((content) => content.length === 20_000)).toBe(true);
  });
});
