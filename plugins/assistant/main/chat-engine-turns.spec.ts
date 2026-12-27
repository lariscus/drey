import { describe, expect, it, vi } from 'vitest';
import { ChatEngine, type ChatEnginePorts, type ChatFn } from './chat-engine';
import { VaultChatNoteStore } from '../../../shared/conversation/vault-store';
import { parseChatNote } from '../shared/chat-note';
import type { AskRequest } from '../shared/ask';
import type { LlmChatResult } from '../../../shared/llm';
import { DEFAULT_APP_CONFIG } from '../../../shared/config/defaults';

/** What a chat keeps between turns: a failed first question, a provider's session, and one turn at a time. */

const ask = (over: Partial<AskRequest> = {}): AskRequest => ({ question: 'Q', note: null, extraFiles: [], images: [], chatPath: null, noteKey: null, vaultIds: [], web: false, ...over });

type Reply = (options: NonNullable<Parameters<ChatFn>[1]>, index: number) => LlmChatResult | Promise<LlmChatResult>;

function world(reply: Reply, ports: Partial<ChatEnginePorts> = {}) {
  const files = new Map<string, string>();
  const removed: string[] = [];
  const store = new VaultChatNoteStore({
    read: async (path) => files.get(path) ?? Promise.reject(new Error(`missing ${path}`)),
    writeAnnounced: async (path, text) => void files.set(path, text),
    remove: async (path) => (removed.push(path), void files.delete(path)),
    listMarkdownFiles: async () => [...files.keys()],
  });
  const config = structuredClone({ ...DEFAULT_APP_CONFIG, llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, provider: 'claude-code' as string, model: 'm' } }) as typeof DEFAULT_APP_CONFIG;
  /** One call: the session it went on with (null: the whole chat was sent) and what was sent. */
  const calls: { session: string | null; text: string }[] = [];
  const all = {
    readVaultText: async () => 'the file',
    listVaults: async () => [{ id: 'v', name: 'V', active: true }],
    activeVaultId: async () => 'v',
    resolveAssetPath: () => null,
    picturesOf: async () => [],
    pagesOf: async () => [],
    onDelta: () => undefined,
    onReasoning: () => undefined,
    onToolEvent: () => undefined,
    tasksTool: () => null,
    templateTools: () => null,
    ...ports,
  } as ChatEnginePorts;
  const start = (): ChatEngine =>
    new ChatEngine(
      store,
      () => config,
      async (messages, options) => {
        calls.push({ session: options?.sessionRef ?? null, text: messages.map((message) => message.content).join('\n') });
        return reply(options ?? {}, calls.length - 1);
      },
      () => ({ tools: config.llm.provider !== 'claude-code', streaming: false, sessions: config.llm.provider === 'claude-code', modelListing: false, imageAttachments: false }),
      all,
    );
  return { files, removed, store, calls, engine: start(), restart: start, on: (provider: string) => void Object.assign(config.llm, { provider }) };
}

const sessions = (w: { calls: { session: string | null }[] }): (string | null)[] => w.calls.map((call) => call.session);

describe('an answer the output limit cut', () => {
  it('keeps that with the turn; a whole one keeps nothing', async () => {
    const w = world((_options, index) => (index === 0 ? { text: 'The first half', truncated: true } : { text: 'Whole.' }));
    const { chatPath } = await w.engine.ask(ask());
    await w.engine.ask(ask({ chatPath }));
    const answers = parseChatNote(w.files.get(chatPath)!).turns.filter((turn) => turn.role === 'assistant');
    expect(answers.map((turn) => turn.meta.truncated)).toEqual([true, undefined]);
  });
});

describe('a first question that failed', () => {
  it('leaves no chat in the vault: an error, a Stop, an empty answer', async () => {
    const stopped = Object.assign(new Error('Generation cancelled.'), { name: 'AbortError' });
    for (const reply of [() => Promise.reject(new Error('boom')), () => Promise.reject(stopped), () => ({ text: '' })]) {
      const beside: string[] = [];
      const w = world(reply, { discarded: async (chatPath) => void beside.push(chatPath) });
      await expect(w.engine.ask(ask())).rejects.toThrow();
      expect([...w.files.keys()]).toEqual([]);
      expect(w.removed).toHaveLength(1);
      // What was kept beside it goes too.
      expect(beside).toEqual(w.removed);
    }
  });

  it('leaves the note alone when somebody wrote into it, and takes only the question out', async () => {
    const w = world(() => {
      const [path, text] = [...w.files.entries()][0]!;
      w.files.set(path, text.replace('title: "Q"', 'title: "My name for it"'));
      return Promise.reject(new Error('boom'));
    });
    await expect(w.engine.ask(ask())).rejects.toThrow('boom');
    expect(w.removed).toEqual([]);
    const note = [...w.files.values()][0]!;
    expect(note).toContain('My name for it');
    expect(parseChatNote(note).turns).toEqual([]);
  });

  it('never takes a chat that was there before', async () => {
    const w = world((_options, index) => (index === 0 ? { text: 'A', sessionRef: 's1' } : Promise.reject(new Error('boom'))));
    const { chatPath } = await w.engine.ask(ask());
    w.on('lmstudio');
    await expect(w.engine.ask(ask({ chatPath }))).rejects.toThrow('boom');
    expect(parseChatNote(w.files.get(chatPath)!).turns.map((turn) => turn.text)).toEqual(['Q', 'A']);
  });
});

describe('a session of Claude Code', () => {
  const answers: Reply = (options, index) => (options.repoTools === undefined ? { text: `A${index}`, sessionRef: options.sessionRef ?? `s${index}` } : { text: `A${index}`, usage: { inputTokens: 1, outputTokens: 1 } });

  it('ends with an answer of another provider: back on Claude Code the whole chat is sent', async () => {
    const w = world(answers);
    const { chatPath } = await w.engine.ask(ask({ question: 'one' }));
    w.on('lmstudio');
    await w.engine.ask(ask({ question: 'two', chatPath }));
    w.on('claude-code');
    await w.engine.ask(ask({ question: 'three', chatPath }));
    expect(w.calls[2]!.session).toBeNull();
    expect(w.calls[2]!.text).toContain('two');
    // The new session holds every turn, so it goes on.
    await w.engine.ask(ask({ question: 'four', chatPath }));
    expect(sessions(w)).toEqual([null, null, null, 's2']);
  });

  it('is not taken up in an older chat whose last answer counted its tokens: another provider gave it', async () => {
    const w = world(answers);
    const { chatPath } = await w.engine.ask(ask());
    w.on('lmstudio');
    await w.engine.ask(ask({ chatPath }));
    // As such a note stood before: still with the session, and the provider that began the chat.
    w.files.set(chatPath, w.files.get(chatPath)!.replace(/^provider: .*$/m, 'provider: claude-code\nsession: s0'));
    w.on('claude-code');
    await w.engine.ask(ask({ chatPath }));
    expect(w.calls[2]!.session).toBeNull();
  });

  it('that holds a file closed since is left; the new one goes on without it', async () => {
    let closed: string | null = null;
    const w = world(answers, { judgeRead: async (path) => ({ closed: path === 'secret.md' ? closed : null, private: false }) });
    const { chatPath } = await w.engine.ask(ask({ extraFiles: [{ path: 'secret.md', content: 'x', vaultId: 'v' }] as never }));
    await w.engine.ask(ask({ chatPath }));
    closed = 'the folder is on Deny';
    await w.engine.ask(ask({ chatPath }));
    await w.engine.ask(ask({ chatPath }));
    expect(sessions(w)).toEqual([null, 's0', null, 's2']);
    // After a restart nothing says what the session was started without.
    await w.restart().ask(ask({ chatPath }));
    expect(w.calls[4]!.session).toBeNull();
  });
});

describe('one turn at a time', () => {
  it('a turn on a chat that is just being started waits for its first answer', async () => {
    let answer: (result: LlmChatResult) => void = () => undefined;
    const w = world((_options, index) => (index === 0 ? new Promise((resolve) => (answer = resolve)) : { text: 'second' }));
    w.on('lmstudio');
    const first = w.engine.ask(ask({ question: 'first' }));
    await vi.waitFor(() => expect(w.calls).toHaveLength(1));
    const second = w.engine.ask(ask({ question: 'comment', chatPath: [...w.files.keys()][0]! }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(w.calls).toHaveLength(1);
    answer({ text: 'opening' });
    const { chatPath } = await first;
    await second;
    expect(parseChatNote(w.files.get(chatPath)!).turns.map((turn) => turn.text)).toEqual(['first', 'opening', 'comment', 'second']);
  });

  it('Stop reaches a build that waits for the window', async () => {
    const stop = new AbortController();
    const seen: (AbortSignal | undefined)[] = [];
    const note = (_what: unknown, signal?: AbortSignal): Promise<never> => (seen.push(signal), Promise.reject(new Error('stopped')));
    const w = world(async (options) => {
      await options.onToolCall!('build', '{"order":"x"}', stop.signal).catch(() => undefined);
      await options.onToolCall!('propose_view', '{"label":"R","layout":{}}', stop.signal).catch(() => undefined);
      return { text: 'A' };
    }, { build: note, proposeView: note });
    w.on('lmstudio');
    await w.engine.ask(ask({ crew: 'elsewhere', crewAnswer: 'S', views: { panels: [], kinds: [], side: { min: 1 }, bottom: { min: 1, panelMin: 1 }, columns: 2 } as never }));
    expect(seen).toEqual([stop.signal, stop.signal]);
  });
});
