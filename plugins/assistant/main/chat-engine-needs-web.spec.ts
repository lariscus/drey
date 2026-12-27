import { describe, expect, it } from 'vitest';
import { DEFAULT_APP_CONFIG, normalizeAppConfig, type AppConfig } from '../../../shared/app-config';
import { parseChatNote } from '../../../shared/conversation';
import { VaultChatNoteStore } from '../../../shared/conversation/vault-store';
import type { LlmCapabilities, ToolSpec } from '../../../shared/llm';
import type { AskRequest } from '../shared/ask';
import { ChatEngine, type ChatEnginePorts } from './chat-engine';

/** An answer that lacked the web: the model says so with a tool, and the turn keeps it for the button below it. */
const ask = (overrides: Partial<AskRequest> = {}): AskRequest => ({ question: 'Which ferry?', note: null, extraFiles: [], images: [], chatPath: null, noteKey: null, vaultIds: ['v1'], web: false, ...overrides });

function harness(search = true) {
  const files = new Map<string, string>();
  const store = new VaultChatNoteStore({
    read: async (path) => files.get(path) ?? Promise.reject(new Error(`missing ${path}`)),
    writeAnnounced: async (path, content) => void files.set(path, content),
    listMarkdownFiles: async () => [...files.keys()],
  });
  const config: AppConfig = normalizeAppConfig({
    llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, provider: 'lmstudio', model: 'm', mayReadPrivate: true },
    tools: { webSearch: { enabled: search, provider: 'duckduckgo' } },
  });
  const ports: ChatEnginePorts = {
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
  };
  const caps: LlmCapabilities = { tools: true, streaming: false, sessions: false, modelListing: true, imageAttachments: false };
  const calls: { offered: boolean; prompt: string; answer: string }[] = [];
  const engine = new ChatEngine(
    store,
    () => config,
    async (messages, options) => {
      const own = options as { tools?: readonly ToolSpec[]; onToolCall?: (name: string, args: string) => Promise<string> } | undefined;
      const answer = (await own?.onToolCall?.('needs_web', '{}')) ?? '';
      calls.push({ offered: own?.tools?.some((tool) => tool.name === 'needs_web') === true, prompt: messages.map((message) => message.content ?? '').join('\n'), answer });
      return { text: 'Not in the notes.', toolTrace: [] };
    },
    () => caps,
    ports,
  );
  const kept = (path: string): boolean => parseChatNote(files.get(path)!).turns.at(-1)?.meta.needsWeb === true;
  return { engine, store, calls, kept };
}

describe('an answer that lacked the web', () => {
  it.each([['off', true], ['not set up', false]])('is reported while the web is %s, and the chat note keeps it', async (_case, search) => {
    const { engine, calls, kept } = harness(search);
    const { chatPath } = await engine.ask(ask());
    expect(calls[0]).toMatchObject({ offered: true, answer: expect.stringContaining('The button stands under your answer') });
    expect(kept(chatPath)).toBe(true);
  });

  it('is not asked for where the call can search', async () => {
    const { engine, calls, kept } = harness();
    const { chatPath } = await engine.ask(ask({ web: true }));
    expect(calls[0]).toMatchObject({ offered: false, answer: 'Error: there is no tool "needs_web" in this call.' });
    expect(kept(chatPath)).toBe(false);
  });

  it('offers no button in a conversation that read private notes', async () => {
    const { engine, store, calls, kept } = harness();
    const { chatPath } = await engine.ask(ask({ web: true }));
    await store.markPrivate(chatPath);
    await engine.ask(ask({ chatPath }));
    expect(calls[1]?.offered).toBe(false);
    expect(kept(chatPath)).toBe(false);
  });

  it('sent again below an answer that did something, the model is told that this stands', async () => {
    const { engine, calls } = harness();
    const { chatPath } = await engine.ask(ask());
    await engine.ask(ask({ chatPath, web: true, again: true }));
    expect(calls.map(({ prompt }) => prompt.includes('do what was missing'))).toEqual([false, true]);
  });
});
