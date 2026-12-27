import { describe, expect, it } from 'vitest';
import { PrivateReads } from './private-reads';
import { DEFAULT_APP_CONFIG } from '../../../shared/config/defaults';
import { readChatNoteFrontmatter } from '../../../shared/conversation';
import { VaultChatNoteStore } from '../../../shared/conversation/vault-store';
import type { AppConfig } from '../../../shared/app-config';
import type { AskRequest } from '../shared/ask';
import { ChatEngine, type ChatEnginePorts } from './chat-engine';

/** D-293: a turn that read a *Private* folder leaves its record in the chat note, whatever became of the turn. */

const CONFIG = (mayReadPrivate: boolean): AppConfig => ({
  ...DEFAULT_APP_CONFIG,
  llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, provider: 'openai-compat', model: 'm1', baseUrl: 'https://models.example.com/v1', mayReadPrivate },
});
type End = () => Promise<{ readonly text: string }>;
const answers: End = async () => ({ text: 'Answer.' });
const fails: End = () => Promise.reject(new Error('down'));

function world() {
  const files = new Map<string, string>();
  const state = { reads: false, end: answers, flag: true, readOnly: false, during: '', kept: '', times: 1, asked: 0 };
  const store = new VaultChatNoteStore({
    read: async (path) => files.get(path) ?? Promise.reject(new Error(`missing ${path}`)),
    writeAnnounced: async (path, content) => (state.readOnly ? Promise.reject(new Error('read-only')) : void files.set(path, content)),
    listMarkdownFiles: async () => [...files.keys()],
  });
  const nothing = (): null => null;
  const ports = {
    readVaultText: async () => '',
    listVaults: async () => [{ id: 'v1', name: 'Home', active: true }],
    workspaces: async () => [],
    activeVaultId: async () => 'v1',
    judgeRead: async (path: string) => ({ closed: null, private: path.startsWith('private/') }),
    resolveAssetPath: nothing,
    picturesOf: async () => [],
    pagesOf: async () => [],
    onDelta: nothing,
    onReasoning: nothing,
    onToolEvent: nothing,
    tasksTool: nothing,
    templateTools: nothing,
    sentence: (key: string) => key,
  } as unknown as ChatEnginePorts;
  let at = '';
  const engine = new ChatEngine(
    store,
    () => CONFIG(state.flag),
    async (_messages, options) => {
      state.asked += 1;
      for (let i = 0; state.reads && i < state.times; i++) {
        // The host hands the text over once this resolves, and keeps it back when it rejects.
        state.kept = await Promise.resolve((options as { vaultToolsReadPrivate?: () => unknown }).vaultToolsReadPrivate!()).then(() => '', (error: Error) => error.message);
      }
      state.during = files.get(at) ?? '';
      return state.end();
    },
    () => ({ tools: true, streaming: false, sessions: false, modelListing: false, imageAttachments: false }),
    ports,
  );
  const ask = (question: string, more: Partial<AskRequest> = {}): ReturnType<ChatEngine['ask']> =>
    engine.ask({ question, note: null, extraFiles: [], images: [], chatPath: at === '' ? null : at, noteKey: null, vaultIds: [], web: false, ...more });
  const begin = async (): Promise<string> => (at = (await ask('Hello.')).chatPath);
  const marked = (): boolean => readChatNoteFrontmatter(files.get(at)!).readPrivate === true;
  return { files, state, store, engine, ask, begin, marked };
}

describe('the record of a turn that read a Private folder (D-293)', () => {
  it('stands in the note while the turn still runs, and after it failed; the chat is bound from then on', async () => {
    const w = world();
    await w.begin();
    expect(w.marked()).toBe(false);
    Object.assign(w.state, { reads: true, end: fails });
    await expect(w.ask('Read it.')).rejects.toThrow('down');
    expect([w.state.during.includes('readPrivate: true'), w.marked()]).toEqual([true, true]);
    Object.assign(w.state, { reads: false, end: answers, flag: false });
    await expect(w.ask('And now?')).rejects.toThrow('assistant.ask.bound');
  });

  it('a private file attached is recorded, also when the turn failed', async () => {
    const w = world();
    await w.begin();
    w.state.end = fails;
    await expect(w.ask('What is in it?', { extraFiles: [{ path: 'private/x.md', body: 'x', vaultId: 'v1' }] })).rejects.toThrow('down');
    expect(w.marked()).toBe(true);
  });

  it('a later read of the same turn writes it, where the first could not', async () => {
    const w = world();
    const chat = await w.begin();
    const { markPrivate } = w.store;
    let tries = 0;
    w.store.markPrivate = (id) => (++tries === 1 ? Promise.resolve(false) : markPrivate.call(w.store, id));
    Object.assign(w.state, { reads: true, times: 2 });
    await w.ask('Read both.');
    expect([w.state.kept, w.marked(), w.engine.privateReads.holds(chat)]).toEqual(['', true, false]);
  });

  it('a private file attached is not sent when the read cannot be recorded', async () => {
    const w = world();
    await w.begin();
    w.store.markPrivate = () => Promise.resolve(false);
    w.state.asked = 0;
    await expect(w.ask('What is in it?', { extraFiles: [{ path: 'private/x.md', body: 'x', vaultId: 'v1' }] })).rejects.toThrow('assistant.ask.unrecorded');
    expect(w.state.asked).toBe(0);
  });

  it('stays when the turn is cut from the note', async () => {
    const w = world();
    const chat = await w.begin();
    w.state.reads = true;
    await w.ask('Read it.');
    await w.store.truncateFrom(chat, 2);
    expect(w.marked()).toBe(true);
  });

  it('a note that does not take it leaves the chat held while this Drey runs', async () => {
    const w = world();
    const chat = await w.begin();
    Object.assign(w.state, { reads: true, end: () => ((w.state.readOnly = false), fails()) });
    const { markPrivate } = w.store;
    w.store.markPrivate = () => Promise.reject(new Error('read-only'));
    await expect(w.ask('Read it.')).rejects.toThrow('down');
    w.store.markPrivate = markPrivate.bind(w.store);
    expect([w.marked(), w.engine.privateReads.holds(chat)]).toEqual([false, true]);
    expect(w.state.kept).toContain('could not be written down');
    Object.assign(w.state, { reads: false, flag: false });
    await expect(w.ask('And now?')).rejects.toThrow('assistant.ask.bound');
  });
});

describe('a chat held because its note could not take the record', () => {
  const held = async (): Promise<PrivateReads> => {
    const reads = new PrivateReads({ markPrivate: async () => false } as never, () => undefined);
    await reads.record('chats/12/a.md');
    return reads;
  };

  it('stays held under its new name, and under that of its moved folder', async () => {
    const reads = await held();
    reads.follow('chats/12/a.md', 'chats/12/b.md');
    reads.follow('chats/12', 'old/12');
    expect(['chats/12/a.md', 'chats/12/b.md', 'old/12/a.md', 'old/12/b.md'].map((chat) => reads.holds(chat))).toEqual([true, true, true, true]);
  });

  it('does not hold a chat whose path only starts alike', async () => {
    const reads = await held();
    reads.follow('chats/1', 'old/1');
    expect(reads.holds('old/12/a.md')).toBe(false);
  });
});
