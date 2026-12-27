import { describe, expect, it } from 'vitest';
import type { AppConfig } from '../../../shared/app-config';
import { DEFAULT_APP_CONFIG } from '../../../shared/config/defaults';
import { VaultChatNoteStore } from '../../../shared/conversation/vault-store';
import type { EffortUse, LlmCapabilities } from '../../../shared/llm';
import type { AskRequest } from '../shared/ask';
import { ChatEngine, type ChatEnginePorts } from './chat-engine';

/** How much the model thinks: what the turn is decides it, and a level the owner picked holds for that chat. */
const SETTINGS: AppConfig = { ...DEFAULT_APP_CONFIG, llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, provider: 'anthropic', model: 'm1' } };
const NOTE = { path: 'open/n.md', vaultId: 'v1', body: 'A note.' };
const CONCEPT = { ...NOTE, body: '---\nkind: concept\n---\nA concept.' };

const ask = (overrides: Partial<AskRequest> = {}): AskRequest => ({ question: 'Shorter, please.', note: NOTE, extraFiles: [], images: [], chatPath: null, noteKey: null, vaultIds: ['v1'], web: false, ...overrides });

function harness(effort: EffortUse | undefined) {
  const files = new Map<string, string>();
  const store = new VaultChatNoteStore({
    read: async (path) => files.get(path) ?? Promise.reject(new Error(`missing ${path}`)),
    writeAnnounced: async (path, content) => void files.set(path, content),
    listMarkdownFiles: async () => [...files.keys()],
    remove: async (path) => void files.delete(path),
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
  const caps: LlmCapabilities = { tools: true, streaming: false, sessions: false, modelListing: true, imageAttachments: false, ...(effort === undefined ? {} : { effort }) };
  const sent: (string | undefined)[] = [];
  const failing = { next: false };
  const engine = new ChatEngine(
    store,
    () => SETTINGS,
    async (_messages, options) => {
      sent.push(options?.effort);
      if (failing.next) {
        failing.next = false;
        throw new Error('provider down');
      }
      return { text: 'Answer.', toolTrace: [] };
    },
    () => caps,
    ports,
  );
  return { engine, sent, files, failing };
}

describe('the effort level of a turn', () => {
  it('is Medium for a chat and a change of a text, High for a review and for a concept', async () => {
    const { engine, sent } = harness('default');
    await engine.ask(ask());
    await engine.ask(ask({ reply: 'The thread.' }));
    await engine.ask(ask({ review: 'The hand-over.' }));
    await engine.ask(ask({ note: CONCEPT }));
    expect(sent).toEqual(['medium', 'medium', 'high', 'high']);
  });

  it('is the picked one for as long as that chat goes on, and only there', async () => {
    const { engine, sent, files } = harness('default');
    const { chatPath } = await engine.ask(ask({ effort: 'low' }));
    expect(files.get(chatPath)).toContain('\neffort: low\n');
    await engine.ask(ask({ chatPath, note: CONCEPT }));
    await engine.ask(ask());
    await engine.ask(ask({ chatPath, effort: null }));
    expect(files.get(chatPath)).not.toContain('effort:');
    await engine.ask(ask({ chatPath }));
    expect(sent).toEqual(['low', 'low', 'medium', 'medium', 'medium']);
  });

  it('is named to a server nobody knows only when the owner picked one', async () => {
    const { engine, sent } = harness('picked');
    const { chatPath } = await engine.ask(ask());
    await engine.ask(ask({ chatPath, effort: 'high' }));
    await engine.ask(ask({ chatPath }));
    expect(sent).toEqual([undefined, 'high', 'high']);
  });

  it('is not named to a model that takes none', async () => {
    const { engine, sent } = harness(undefined);
    await engine.ask(ask({ effort: 'high' }));
    expect(sent).toEqual([undefined]);
  });

  it('a value written by hand that is no level counts as none', async () => {
    const { engine, sent, files } = harness('default');
    const { chatPath } = await engine.ask(ask({ effort: 'low' }));
    files.set(chatPath, files.get(chatPath)!.replace('effort: low', 'effort: enormous'));
    await engine.ask(ask({ chatPath }));
    expect(sent).toEqual(['low', 'medium']);
  });

  it('a new chat whose first answer failed goes away with its level', async () => {
    const { engine, files, failing } = harness('default');
    failing.next = true;
    await expect(engine.ask(ask({ effort: 'low' }))).rejects.toThrow('provider down');
    expect([...files.keys()].filter((path) => files.get(path)!.includes('effort'))).toEqual([]);
  });
});
