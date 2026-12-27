import { describe, expect, it } from 'vitest';
import type { AppConfig } from '../../../shared/app-config';
import { DEFAULT_APP_CONFIG } from '../../../shared/config/defaults';
import { VaultChatNoteStore } from '../../../shared/conversation/vault-store';
import { PICTURE_TOKENS, estimateTokens, type ChatAttachment, type ChatMessage } from '../../../shared/llm';
import type { AskRequest } from '../shared/ask';
import { ChatEngine, type ChatEnginePorts, type ChatFn } from './chat-engine';

const WORDS = 'The crane stands at the north gate. '.repeat(120);
const PICTURE: ChatAttachment = { kind: 'image', mediaType: 'image/png', base64: 'AA==' };
const ask = (question: string, chatPath: string | null, images: string[] = []): AskRequest => ({ question, note: null, extraFiles: [], images, chatPath, noteKey: null, vaultIds: [], web: false });
const sizeOf = (messages: readonly ChatMessage[]): number => estimateTokens(messages.map(({ content }) => content ?? '').join('\n'));

/** A hosted model whose window nobody entered: 400,000 are assumed, and `holds` is what it takes. */
function world({ holds = Infinity, says = "This model's maximum context length was exceeded.", contextWindows = {} }: { holds?: number; says?: string; contextWindows?: Record<string, number> }) {
  const files = new Map<string, string>();
  const store = new VaultChatNoteStore({
    read: async (path) => files.get(path) ?? Promise.reject(new Error(`missing ${path}`)),
    writeAnnounced: async (path, text) => void files.set(path, text),
    listMarkdownFiles: async () => [...files.keys()],
  });
  const config: AppConfig = { ...DEFAULT_APP_CONFIG, llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, provider: 'openrouter', model: 'm1', maxOutputTokens: 1000, contextWindows } };
  const sent: { readonly messages: readonly ChatMessage[]; readonly taken: boolean }[] = [];
  const ports = {
    readVaultText: async () => null,
    listVaults: async () => [{ id: 'v1', name: 'Home', active: true }],
    resolveAssetPath: (path: string) => path,
    picturesOf: async (paths: readonly string[]) => paths.map(() => PICTURE),
    pagesOf: async () => [],
    onDelta: () => undefined,
    onReasoning: () => undefined,
    onToolEvent: () => undefined,
    tasksTool: () => null,
    templateTools: () => null,
  } as unknown as ChatEnginePorts;
  const model: ChatFn = async (messages) => {
    const taken = sizeOf(messages) <= holds;
    sent.push({ messages, taken });
    return taken ? { text: WORDS } : Promise.reject(Object.assign(new Error('HTTP 400'), { detail: says }));
  };
  const engine = new ChatEngine(store, () => config, model, () => ({ tools: false, streaming: false, sessions: false, modelListing: false, imageAttachments: true }), ports);
  const chat = async (questions: number, path: string | null = null): Promise<string> => {
    let at = path;
    for (let n = 1; n <= questions; n++) {
      at = (await engine.ask(ask(`Question ${n}? ${WORDS}`, at))).chatPath;
    }
    return at!;
  };
  return { engine, sent, chat };
}

describe('a chat longer than the window of its model', () => {
  it('is sent once more with about half of it, and the next questions fit at once', async () => {
    const { sent, chat } = world({ holds: 30_000 });
    const path = await chat(20);
    const refused = sent.filter(({ taken }) => !taken);
    expect(refused).toHaveLength(1);
    const again = sent[sent.indexOf(refused[0]!) + 1]!;
    expect(again.taken).toBe(true);
    expect(sizeOf(again.messages)).toBeGreaterThan(sizeOf(refused[0]!.messages) / 4);
    expect(again.messages.at(-1)!.content).toBe(refused[0]!.messages.at(-1)!.content);
    await chat(4, path);
    expect(sent.filter(({ taken }) => !taken)).toHaveLength(1);
  });

  it('is sent only once more', async () => {
    const { sent, engine } = world({ holds: 10 });
    await expect(engine.ask(ask('Hello?', null))).rejects.toThrow('HTTP 400');
    expect(sent).toHaveLength(2);
  });

  it('any other refusal stays one', async () => {
    const { sent, engine } = world({ holds: 10, says: 'The API key was rejected.' });
    await expect(engine.ask(ask('Hello?', null))).rejects.toThrow('HTTP 400');
    expect(sent).toHaveLength(1);
  });
});

describe('the pictures of a question', () => {
  it('take their room from the chat before it', async () => {
    const { sent, chat, engine } = world({ contextWindows: { m1: 60_000 } });
    const path = await chat(20);
    await engine.ask(ask('And now?', path));
    const without = sizeOf(sent.at(-1)!.messages);
    expect(without).toBeGreaterThan(30_000);
    await engine.ask(ask('And these?', path, Array.from({ length: 16 }, (_, n) => `p${n}.png`)));
    expect(sizeOf(sent.at(-1)!.messages) + 16 * PICTURE_TOKENS).toBeLessThan(60_000);
  });
});
