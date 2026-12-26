import { describe, expect, it } from 'vitest';
import { DEFAULT_APP_CONFIG, normalizeAppConfig } from '../../../shared/app-config';
import { parseChatNote } from '../../../shared/conversation';
import { VaultChatNoteStore } from '../../../shared/conversation/vault-store';
import type { LlmChatResult } from '../../../shared/llm';
import type { AskRequest } from '../shared/ask';
import { ChatEngine, type ChatEnginePorts } from './chat-engine';

/** An answer whose tool rounds were used up: the chat note keeps it for *Continue*, and the next turn is told to go on. */
const ask = (own: Partial<AskRequest> = {}): AskRequest => ({ question: 'Compare the papers.', note: null, extraFiles: [], images: [], chatPath: null, noteKey: null, vaultIds: ['v1'], web: false, ...own });

function harness() {
  const files = new Map<string, string>();
  const store = new VaultChatNoteStore({
    read: async (path) => files.get(path) ?? Promise.reject(new Error(`missing ${path}`)),
    writeAnnounced: async (path, content) => void files.set(path, content),
    listMarkdownFiles: async () => [...files.keys()],
  });
  const config = normalizeAppConfig({ llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, provider: 'lmstudio', model: 'm' } });
  const ports: ChatEnginePorts = {
    readVaultText: async () => null,
    listVaults: async () => [{ id: 'v1', name: 'Home', active: true }],
    resolveAssetPath: () => null,
    readAssetBase64: async () => null,
    onDelta: () => undefined,
    onReasoning: () => undefined,
    onToolEvent: () => undefined,
    tasksTool: () => null,
    templateTools: () => null,
  };
  const prompts: string[] = [];
  const replies: LlmChatResult[] = [{ text: 'Three of nine read.', toolBudgetExhausted: true }, { text: 'All nine compared.' }];
  const engine = new ChatEngine(
    store,
    () => config,
    async (messages) => (prompts.push(String(messages.at(-1)?.content)), replies.shift()!),
    () => ({ tools: true, streaming: false, sessions: false, modelListing: true, imageAttachments: false }),
    ports,
  );
  return { engine, prompts, meta: (path: string) => parseChatNote(files.get(path)!).turns.at(-1)?.meta };
}

describe('an answer whose tool rounds were used up', () => {
  it('is kept as one, and Continue tells the model to go on from there', async () => {
    const { engine, prompts, meta } = harness();
    const { chatPath } = await engine.ask(ask());
    expect(meta(chatPath)?.roundsUsedUp).toBe(true);
    await engine.ask(ask({ question: 'Continue', chatPath, goOn: true }));
    expect(prompts.map((prompt) => prompt.includes('GO ON:'))).toEqual([false, true]);
    expect(meta(chatPath)?.roundsUsedUp).toBeUndefined();
  });
});
