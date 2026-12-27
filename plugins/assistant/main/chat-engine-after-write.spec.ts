import { describe, expect, it, vi } from 'vitest';
import { ChatEngine, type ChatEnginePorts, type ChatFn } from './chat-engine';
import { AssistantResponder } from './assistant-responder';
import { parseChatNote } from '../../../shared/conversation';
import { VaultChatNoteStore } from '../../../shared/conversation/vault-store';
import { DEFAULT_APP_CONFIG, normalizeAppConfig, type AppConfig } from '../../../shared/app-config';
import type { LlmCapabilities } from '../../../shared/llm';
import { askBlocks } from '../shared/ask-turn';

/**
 * D-314: after the answer is in the chat note the engine still writes the turn manifest, an edit's outcome and what
 * the turn saw of the document. One of those failing must not make the written turn an error (the window would give
 * the words back, and a second Send would put the turn in twice): it is said beside the answer.
 */
function harness(fail: { manifest?: boolean; seen?: boolean } = {}, chat?: ChatFn) {
  const files = new Map<string, string>();
  const logged: string[] = [];
  const store = new VaultChatNoteStore({
    read: async (path) => files.get(path) ?? Promise.reject(new Error(`missing ${path}`)),
    writeAnnounced: async (path, text) => (files.set(path, text), 0),
    listMarkdownFiles: async () => [...files.keys()],
  });
  const config: AppConfig = normalizeAppConfig({ ...DEFAULT_APP_CONFIG, llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, model: 'glm-5.3' } });
  const capabilities: LlmCapabilities = { tools: false, streaming: true, sessions: false, modelListing: true, imageAttachments: false };
  const ports: ChatEnginePorts = {
    readVaultText: async () => null,
    listVaults: async () => [{ id: 'v1', name: 'Notes', active: true }],
    resolveAssetPath: () => null,
    picturesOf: async () => [],
    pagesOf: async () => [],
    onDelta: () => undefined,
    onReasoning: () => undefined,
    onToolEvent: () => undefined,
    tasksTool: () => null,
    templateTools: () => null,
    toolSpecs: () => [],
    manifests: { append: async () => (fail.manifest === true ? Promise.reject(new Error('disk full')) : undefined) },
    seenDocuments: {
      read: async () => null,
      write: async () => (fail.seen === true ? Promise.reject(new Error('no space left')) : undefined),
    },
    activeVaultId: async () => 'v1',
    log: (message) => void logged.push(message),
  };
  const engine = new ChatEngine(store, () => config, chat ?? (async () => ({ text: 'Antwort.', usage: { inputTokens: 9, outputTokens: 4 } })), () => capabilities, ports);
  return { engine, files, logged };
}

const ASK = {
  question: 'Worum geht es?',
  note: null as { path: string; body: string } | null,
  extraFiles: [] as { path: string; body: string }[],
  images: [] as string[],
  chatPath: null as string | null,
  noteKey: null as string | null,
  vaultIds: [] as string[],
  web: false,
};

describe('a turn that is in the chat note (D-314)', () => {
  it('stands when its manifest fails after the write: answered, the failure beside it, the note written once', async () => {
    const h = harness({ manifest: true });
    const result = await h.engine.ask(ASK);
    expect(result.outcome).toEqual({ kind: 'answer', text: 'Antwort.' });
    expect(result.afterWrite).toEqual([{ step: 'manifest', reason: 'disk full' }]);
    expect(parseChatNote(h.files.get(result.chatPath)!).turns.map((turn) => turn.text)).toEqual(['Worum geht es?', 'Antwort.']);
    expect(h.logged.some((line) => line.includes('disk full'))).toBe(true);
  });

  it('runs every later step though one failed, and names each that did', async () => {
    const h = harness({ manifest: true, seen: true });
    const result = await h.engine.ask({ ...ASK, note: { path: 'notes/a.md', body: '# A\n' } });
    expect(result.afterWrite).toEqual([
      { step: 'manifest', reason: 'disk full' },
      { step: 'seen-document', reason: 'no space left' },
    ]);
  });

  it('reaches the base as a written turn with the failure beside it, never an error', async () => {
    const h = harness({ manifest: true });
    const responder = new AssistantResponder({ ask: (request, taskId) => h.engine.ask(request, taskId), cancel: () => undefined });
    const sink = { delta: () => undefined, reasoning: () => undefined, step: () => undefined };
    const turn = { turnId: 't1', conversation: { id: null }, text: ASK.question, web: false, vaults: [], blocks: askBlocks(ASK) };
    const result = await responder.respond(turn, sink, new AbortController().signal);
    expect(result).toMatchObject({ text: 'Antwort.', afterWrite: [{ step: 'manifest', reason: 'disk full' }] });
    expect(result.error).toBeUndefined();
    expect(result.conversationId).toMatch(/^chats\//);
  });
});

describe("a Stop before the answer is written (D-314's reviews)", () => {
  // The base's turn runner makes a responder that rejects after Stop `cancelled` (`electron/conversation/conversation-turns.spec.ts`);
  // here the Stop reaches the real responder and engine, as `ConversationTurns.run` aborts the turn's signal.
  const stopped = async (question: string) => {
    const stops = new Map<string, () => void>();
    // The model call waits until the task is stopped, as `ctx.llm.cancelTask` makes the real one reject.
    const chat: ChatFn = (_messages, options) =>
      new Promise((_resolve, reject) => stops.set(options?.taskId ?? '', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
    const h = harness({}, chat);
    const responder = new AssistantResponder({ ask: (request, taskId) => h.engine.ask(request, taskId), cancel: (taskId) => stops.get(taskId)?.() });
    const sink = { delta: () => undefined, reasoning: () => undefined, step: () => undefined };
    const stop = new AbortController();
    const ask = { ...ASK, question };
    const running = responder.respond({ turnId: 't1', conversation: { id: null }, text: question, web: false, vaults: [], blocks: askBlocks(ask) }, sink, stop.signal);
    const outcome = running.then(() => 'answered', (error: unknown) => (error instanceof Error ? error.name : 'other'));
    await vi.waitFor(() => expect(stops.has('t1')).toBe(true));
    const [chatPath] = [...h.files.keys()];
    const before = parseChatNote(h.files.get(chatPath!)!).turns.length;
    stop.abort();
    return { outcome: await outcome, before, after: parseChatNote(h.files.get(chatPath!)!).turns.length, logged: h.logged };
  };

  it('rejects as aborted, never written, and takes the message out of the note again', async () => {
    expect(await stopped('Worum geht es?')).toEqual({ outcome: 'AbortError', before: 1, after: 0, logged: [] });
  });

  it('takes out a message whose last paragraph the note reads as attachments — a [[link]] line or an image line', async () => {
    for (const question of ['Summarise this\n\n[[Meeting]]', 'What is in it?\n\n![](assets/shot.png)']) {
      expect(await stopped(question)).toEqual({ outcome: 'AbortError', before: 1, after: 0, logged: [] });
    }
  });
});
