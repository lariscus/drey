import { describe, expect, it } from 'vitest';
import type { AppConfig } from '../../../shared/app-config';
import { DEFAULT_APP_CONFIG } from '../../../shared/config/defaults';
import { parseChatNote } from '../../../shared/conversation';
import { VaultChatNoteStore } from '../../../shared/conversation/vault-store';
import type { ChatMessage, LlmChatResult, ToolSpec } from '../../../shared/llm';
import type { AskRequest } from '../shared/ask';
import { ChatEngine, type ChatEnginePorts, type ChatFn } from './chat-engine';
import { EXTERNAL_BOUND } from './conversation-binding';

/** A long chat in a known window (req-608): old results give way in what is sent, and in nothing else. */
type Sent = NonNullable<Parameters<ChatFn>[1]>;

const TOOLS: readonly ToolSpec[] = [{ name: 'vault_read', description: 'Read a note.', parameters: { type: 'object', properties: {} }, again: true }];
const TEXT = 'The crane stands at the north gate. '.repeat(50);
const ask = (question: string, chatPath: string | null): AskRequest => ({ question, note: null, extraFiles: [], images: [], chatPath, noteKey: null, vaultIds: ['v1'], web: true });

function world(contextWindows: Record<string, number>) {
  const files = new Map<string, string>();
  const store = new VaultChatNoteStore({
    read: async (path) => files.get(path) ?? Promise.reject(new Error(`missing ${path}`)),
    writeAnnounced: async (path, text) => void files.set(path, text),
    listMarkdownFiles: async () => [...files.keys()],
  });
  const llm = { ...DEFAULT_APP_CONFIG.llm, enabled: true, provider: 'openai-compat' as const, model: 'm1', baseUrl: 'http://127.0.0.1:1234/v1', mayReadPrivate: true, maxOutputTokens: 1000, contextWindows };
  const config: AppConfig = { ...DEFAULT_APP_CONFIG, llm, tools: { ...DEFAULT_APP_CONFIG.tools, webFetch: { enabled: true, approval: 'ask', searchForms: false }, servers: [] } };
  const prompts: (readonly ChatMessage[])[] = [];
  const calls: Sent[] = [];
  const ports = {
    readVaultText: async () => null,
    listVaults: async () => [{ id: 'v1', name: 'Home', active: true }],
    resolveAssetPath: () => null,
    picturesOf: async () => [],
    pagesOf: async () => [],
    onDelta: () => undefined,
    onReasoning: () => undefined,
    onToolEvent: () => undefined,
    tasksTool: () => null,
    templateTools: () => null,
    toolSpecs: () => TOOLS,
  } as unknown as ChatEnginePorts;
  const model: ChatFn = async (messages, options) => {
    prompts.push(messages);
    calls.push(options ?? {});
    const n = prompts.length;
    if (n === 1) {
      await options?.vaultToolsReadPrivate?.({ name: 'vault_read', argsJson: '{"path":"private/n1.md"}' });
      await options?.vaultToolsReadForeign?.(['example.org']);
    }
    const toolTrace: ChatMessage[] = [
      { role: 'assistant', content: null, tool_calls: [{ id: `t${n}`, type: 'function', function: { name: 'vault_read', arguments: `{"path":"private/n${n}.md"}` } }] },
      { role: 'tool', tool_call_id: `t${n}`, content: TEXT },
    ];
    return { text: `Answer ${n}.`, toolTrace } satisfies LlmChatResult;
  };
  const engine = new ChatEngine(store, () => config, model, () => ({ tools: true, streaming: false, sessions: true, modelListing: false, imageAttachments: false }), ports);
  return { engine, files, prompts, calls };
}

async function chat(contextWindows: Record<string, number>, questions: number) {
  const w = world(contextWindows);
  let path: string | null = null;
  for (let n = 1; n <= questions; n++) {
    path = (await w.engine.ask(ask(`Question ${n}?`, path))).chatPath;
  }
  return { ...w, note: w.files.get(path!)! };
}
const cleared = (messages: readonly ChatMessage[]): number => messages.filter(({ role, content }) => role === 'tool' && content!.startsWith('[Left out to save room')).length;

describe('a long chat in a window that is known', () => {
  it('sends old reads as a line, every word, and the newest read whole', async () => {
    const { prompts } = await chat({ m1: 12_000 }, 16);
    const last = prompts.at(-1)!;
    const results = last.filter(({ role }) => role === 'tool');
    expect(cleared(last)).toBeGreaterThan(0);
    expect(results.at(-1)!.content).toBe(TEXT);
    expect(results[0]!.content).toBe('[Left out to save room: what vault_read {"path":"private/n1.md"} answered. Call it again if you need it.]');
    const said = JSON.stringify(last);
    for (let n = 1; n < 16; n++) {
      expect(said).toContain(`Question ${n}?`);
      expect(said).toContain(`Answer ${n}.`);
    }
  });

  it('keeps every result whole in the chat note, and its entries of what was read', async () => {
    const { note, prompts } = await chat({ m1: 12_000 }, 16);
    expect(cleared(prompts.at(-1)!)).toBeGreaterThan(0);
    expect(note).not.toContain('Left out to save room');
    const answers = parseChatNote(note).turns.filter(({ role }) => role === 'assistant');
    expect(answers).toHaveLength(16);
    expect(note.split(TEXT.trim()).length - 1).toBe(16);
  });

  it('holds what was read of others and of a Private folder, though the text itself is no longer sent', async () => {
    const { note, prompts, calls } = await chat({ m1: 12_000 }, 16);
    expect(prompts.at(-1)!.find(({ role }) => role === 'tool')!.content).toMatch(/^\[Left out/);
    expect(parseChatNote(note).frontmatter.readForeign).toEqual(['example.org']);
    const last = calls.at(-1)!;
    expect(last.vaultToolsForeign?.()).toEqual(['example.org']);
    expect(last.vaultToolsBound?.()).toBe(true);
    expect(last.vetExternalCall?.('web_fetch', '{}')).toBe(EXTERNAL_BOUND);
  });
});

describe('a long chat in a window that is only assumed', () => {
  it('sends every result as it stands', async () => {
    const { prompts } = await chat({}, 60);
    const last = prompts.at(-1)!;
    expect(cleared(last)).toBe(0);
    expect(last.filter(({ role }) => role === 'tool').length).toBeGreaterThan(0);
    expect(JSON.stringify(last)).not.toContain('Question 1?');
  });
});
