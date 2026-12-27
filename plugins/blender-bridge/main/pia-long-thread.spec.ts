import { describe, expect, it } from 'vitest';
import { DEFAULT_PROJECT } from '../shared/project-file';
import { TOOL } from '../shared/tools';
import type { ChatMessage, LlmChatResult } from '../../../shared/llm';
import { ImageStore } from './image-store';
import { PiaTurnHost, type TurnPorts } from './pia-turn';

/** A long thread, whose tool results stand in memory whole (req-608). */
async function thread(windowKnown: boolean, turns: number): Promise<readonly ChatMessage[]> {
  const sent: (readonly ChatMessage[])[] = [];
  const ports: TurnPorts = {
    chat: async (messages) => {
      sent.push(messages);
      const id = `c${sent.length}`;
      const toolTrace: ChatMessage[] = [
        { role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name: TOOL.sceneInfo, arguments: '{}' } }] },
        { role: 'tool', tool_call_id: id, content: `Scene ${id}: ${'lamp '.repeat(2400)}` },
      ];
      return { text: `Looked, ${id}.`, toolTrace } as LlmChatResult;
    },
    cancel: () => undefined,
    scenePrivate: async () => false,
    capabilities: () => ({ tools: true, streaming: true, sessions: false, modelListing: false, imageAttachments: true }),
    companion: () => null,
    project: async () => ({ project: DEFAULT_PROJECT, closed: false, private: false }),
    vaultId: () => 'v1',
    readsPrivate: () => false,
    contextWindow: () => Promise.resolve(32_000),
    windowKnown: () => Promise.resolve(windowKnown),
    runBlenderTool: () => Promise.resolve(''),
    changed: () => undefined,
    text: (key) => key,
    connection: () => ({ provider: 'anthropic', model: 'm', local: false }),
    offered: () => [],
    keep: async () => undefined,
  };
  const host = new PiaTurnHost(ports, new ImageStore());
  for (let n = 1; n <= turns; n++) {
    await host.send(`Question ${n}?`);
  }
  return sent.at(-1)!;
}

describe('a long thread with Blender', () => {
  it('sends old looks at the scene as a line in a window that is known, and keeps the words', async () => {
    const last = await thread(true, 14);
    const results = last.filter(({ role }) => role === 'tool').map(({ content }) => content!);
    expect(results[0]).toBe(`[Left out to save room: what ${TOOL.sceneInfo} {} answered. Call it again if you need it.]`);
    expect(results.at(-1)).toMatch(/^Scene c13: lamp/);
    expect(last.some(({ content }) => content === 'Question 1?')).toBe(true);
  });

  it('sends every result as it stands in one that is only assumed', async () => {
    const last = await thread(false, 14);
    expect(last.some(({ content }) => content?.startsWith('[Left out') === true)).toBe(false);
    expect(last.some(({ content }) => content === 'Question 1?')).toBe(false);
  });
});

it('a model whose window is smaller than assumed is asked once more with less of the thread, and only once', async () => {
  let refuse = true;
  const sent: number[] = [];
  const ports = {
    chat: async (messages: readonly ChatMessage[]) => {
      sent.push(messages.length);
      if (sent.length > 6 && refuse) {
        refuse = false;
        throw Object.assign(new Error('HTTP 400'), { detail: 'context_length_exceeded' });
      }
      return { text: 'word '.repeat(400) } as LlmChatResult;
    },
    cancel: () => undefined,
    scenePrivate: async () => false,
    capabilities: () => ({ tools: true, streaming: true, sessions: false, modelListing: false, imageAttachments: true }),
    companion: () => null,
    project: async () => ({ project: DEFAULT_PROJECT, closed: false, private: false }),
    vaultId: () => 'v1',
    readsPrivate: () => false,
    contextWindow: () => Promise.resolve(400_000),
    runBlenderTool: () => Promise.resolve(''),
    changed: () => undefined,
    text: (key: string) => key,
    connection: () => ({ provider: 'openrouter', model: 'm', local: false }),
    offered: () => [],
    keep: async () => undefined,
  } as unknown as TurnPorts;
  const host = new PiaTurnHost(ports, new ImageStore());
  for (let n = 1; n <= 7; n++) {
    await host.send(`Question ${n}?`);
  }
  expect(sent).toHaveLength(8);
  expect(sent[7]).toBeLessThan(sent[6]!);
  expect(host.state().entries.some(({ error }) => error !== undefined)).toBe(false);
});
