import { describe, expect, it } from 'vitest';
import { ChatEngine, type ChatEnginePorts } from './chat-engine';
import { UNCHECKED_KEY } from './conversation-binding';
import type { ReadJudge } from './replay-access';
import { parseChatNote } from '../../../shared/conversation';
import { VaultChatNoteStore } from '../../../shared/conversation/vault-store';
import type { AskRequest } from '../shared/ask';
import type { ChatMessage, LlmCapabilities, LlmChatResult } from '../../../shared/llm';
import type { AppConfig } from '../../../shared/app-config';
import type { AccessWorkspace } from '../../../shared/vault-tools';
import { DEFAULT_APP_CONFIG } from '../../../shared/config/defaults';

/**
 * The conversation binding (ADR-0141, it replaces milestone 896's marking): a note conversation that read
 * a Private folder stays bound to connections allowed to read one. A turn on any other is refused before any provider
 * call with the catalog's sentence; a turn records the read when what it carries lies in a Private folder, or when the
 * host reports a tool result that let one through (`vaultToolsReadPrivate`).
 */
const VAULTS = [{ id: 'v1', name: 'Home', active: true }] as const;
const WORKSPACES: AccessWorkspace[] = [{ active: true, pia: { default: 'open', folders: { 'main/private': 'local' } }, sources: [{ name: 'Home', kind: 'main', vaultId: 'v1' }] }];
const SENTENCE = 'catalog: assistant.ask.bound';

const config = (mayReadPrivate: boolean): AppConfig => ({
  ...DEFAULT_APP_CONFIG,
  llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, provider: 'openai-compat', model: 'm1', baseUrl: 'https://models.example.com/v1', mayReadPrivate },
  tools: { ...DEFAULT_APP_CONFIG.tools, webFetch: { enabled: false, approval: 'ask' }, servers: [] },
});
const FLAGGED = config(true);
const UNFLAGGED = config(false);
const CAPS: LlmCapabilities = { tools: true, streaming: false, sessions: true, modelListing: false, imageAttachments: false };
const PRIVATE_FILE = { path: 'private/health.md', body: 'PRIVATE BODY', vaultId: 'v1' };

function askRequest(overrides: Partial<AskRequest>): AskRequest {
  return { question: 'q', note: null, extraFiles: [], images: [], chatPath: null, noteKey: null, vaultIds: [], web: false, ...overrides };
}

type Options = Record<string, unknown> & { vaultToolsReadPrivate?: (call: { name: string; argsJson: string }) => void };

function harness() {
  const files = new Map<string, string>();
  const store = new VaultChatNoteStore({
    read: async (path) => files.get(path) ?? Promise.reject(new Error(`missing ${path}`)),
    writeAnnounced: async (path, content) => void files.set(path, content),
    listMarkdownFiles: async () => [...files.keys()],
  });
  const calls: Array<{ messages: readonly ChatMessage[]; options: Options }> = [];
  const state: { config: AppConfig; readsPrivate: boolean; workspaces: AccessWorkspace[] | null; sessions: boolean } = { config: FLAGGED, readsPrivate: false, workspaces: WORKSPACES, sessions: true };
  const reads: Array<{ path: string; vaultId: string | null }> = [];
  const judged: Array<{ path: string; vaultId?: string; mayReadPrivate: boolean }> = [];
  const ports: ChatEnginePorts = {
    readVaultText: async (path, vaultId) => {
      reads.push({ path, vaultId });
      return `BODY OF ${path}`;
    },
    listVaults: async () => VAULTS,
    workspaces: async () => state.workspaces ?? Promise.reject(new Error('lists unreadable')),
    activeVaultId: async () => 'v1',
    resolveAssetPath: () => null,
    readAssetBase64: async () => null,
    onDelta: () => undefined,
    onReasoning: () => undefined,
    onToolEvent: () => undefined,
    tasksTool: () => null,
    templateTools: () => null,
    sentence: (key) => (key === 'assistant.ask.bound' ? SENTENCE : `catalog: ${key}`),
  };
  // The host's read point, by real path: `notes/link.md` is a link into `private/`, `gone/old.md` lies on Deny now.
  const judge: ReadJudge = async (path, opts) => {
    judged.push({ path, ...(opts.vaultId === undefined ? {} : { vaultId: opts.vaultId }), mayReadPrivate: opts.mayReadPrivate });
    const isPrivate = path.startsWith('private/') || path === 'notes/link.md';
    if (path.startsWith('gone/')) return { closed: 'its folder is on the Deny list', private: false };
    return { closed: isPrivate && !opts.mayReadPrivate ? 'its folder is Private' : null, private: isPrivate };
  };
  const engine = new ChatEngine(
    store,
    () => state.config,
    async (messages, raw) => {
      const options = (raw ?? {}) as Options;
      calls.push({ messages, options });
      if (state.readsPrivate) {
        // The host's half: a vault read let something of a Private folder through.
        options.vaultToolsReadPrivate?.({ name: 'vault_read', argsJson: JSON.stringify({ path: PRIVATE_FILE.path }) });
      }
      const result: LlmChatResult = { text: 'Answer.', sessionRef: 'session-1' };
      return result;
    },
    () => ({ ...CAPS, sessions: state.sessions }),
    ports,
  );
  const answer = (chatPath: string) => parseChatNote(files.get(chatPath)!).turns.filter((turn) => turn.role === 'assistant').at(-1);
  const withJudge = (): void => void (ports.judgeRead = judge);
  return { engine, files, calls, state, answer, reads, judged, withJudge };
}

describe('the conversation binding of the Assistant’s note chat', () => {
  it('a bound conversation asked on a connection without the flag never calls the provider and fails with the sentence', async () => {
    const h = harness();
    const first = await h.engine.ask(askRequest({ question: 'what does it say?', extraFiles: [PRIVATE_FILE] }));
    expect(h.answer(first.chatPath)?.meta.localOnly).toBe(true);
    const before = h.files.get(first.chatPath);

    h.state.config = UNFLAGGED;
    h.calls.length = 0;
    await expect(h.engine.ask(askRequest({ question: 'and now?', chatPath: first.chatPath }))).rejects.toThrow(SENTENCE);
    expect(h.calls).toEqual([]);
    // Nothing of the refused turn is written into the conversation.
    expect(h.files.get(first.chatPath)).toBe(before);
  });

  it('a tool result the host reports as Private sets meta.localOnly; a turn without one does not', async () => {
    const h = harness();
    const plain = await h.engine.ask(askRequest({ question: 'hello', vaultIds: ['v1'] }));
    expect(h.answer(plain.chatPath)?.meta.localOnly).toBeUndefined();
    h.state.readsPrivate = true;
    const read = await h.engine.ask(askRequest({ question: 'read it', vaultIds: ['v1'] }));
    expect(h.answer(read.chatPath)?.meta.localOnly).toBe(true);
  });

  it('a connection with the flag continues a bound conversation and resumes its session', async () => {
    const h = harness();
    const first = await h.engine.ask(askRequest({ question: 'q', extraFiles: [PRIVATE_FILE] }));
    h.calls.length = 0;
    await h.engine.ask(askRequest({ question: 'and now?', chatPath: first.chatPath }));
    expect(h.calls[0]?.options['sessionRef']).toBe('session-1');
  });

  it('an unbound conversation moves to a connection without the flag and resumes as before', async () => {
    const h = harness();
    const first = await h.engine.ask(askRequest({ question: 'hello' }));
    h.state.config = UNFLAGGED;
    h.calls.length = 0;
    await h.engine.ask(askRequest({ question: 'and now?', chatPath: first.chatPath }));
    expect(h.calls[0]?.options['sessionRef']).toBe('session-1');
  });
  it('a file attached before its folder went on the Private list binds the conversation once it is there', async () => {
    const h = harness();
    const LATER = { path: 'later/plan.md', body: 'PLAN', vaultId: 'v1' };
    h.state.config = UNFLAGGED;
    const first = await h.engine.ask(askRequest({ question: 'q', extraFiles: [LATER] }));
    expect(h.answer(first.chatPath)?.meta.localOnly).toBeUndefined();
    h.state.workspaces = [{ active: true, pia: { default: 'open', folders: { 'main/later': 'local' } }, sources: [{ name: 'Home', kind: 'main', vaultId: 'v1' }] }];
    h.calls.length = 0;
    await expect(h.engine.ask(askRequest({ question: 'and now?', chatPath: first.chatPath }))).rejects.toThrow(SENTENCE);
    expect(h.calls).toEqual([]);
  });

  it('H3: a link into a Private folder attached under another name binds, judged by real path', async () => {
    const h = harness();
    h.withJudge();
    const LINK = { path: 'notes/link.md', body: 'LINKED BODY', vaultId: 'v1' };
    const first = await h.engine.ask(askRequest({ question: 'q', extraFiles: [LINK] }));
    expect(h.answer(first.chatPath)?.meta.localOnly).toBe(true);
    expect(h.judged).toContainEqual({ path: 'notes/link.md', vaultId: 'v1', mayReadPrivate: true });
  });

  it('H1: an earlier attachment that lies in Private by real path refuses an unflagged turn before any call', async () => {
    const h = harness();
    const LINK = { path: 'notes/link.md', body: 'LINKED BODY', vaultId: 'v1' };
    h.state.config = UNFLAGGED;
    const first = await h.engine.ask(askRequest({ question: 'q', extraFiles: [LINK] }));
    h.withJudge();
    h.calls.length = 0;
    await expect(h.engine.ask(askRequest({ question: 'and now?', chatPath: first.chatPath }))).rejects.toThrow(SENTENCE);
    expect(h.calls).toEqual([]);
  });

  it('H1: an earlier attachment now on Deny is judged again and not read by the replay', async () => {
    const h = harness();
    h.state.sessions = false;
    const first = await h.engine.ask(askRequest({ question: 'q', extraFiles: [{ path: 'gone/old.md', body: 'OLD BODY', vaultId: 'v1' }, { path: 'open/a.md', body: 'A', vaultId: 'v1' }] }));
    h.withJudge();
    h.calls.length = 0;
    await h.engine.ask(askRequest({ question: 'and now?', chatPath: first.chatPath }));
    // The open one is named for the model to read, the refused one is neither read nor named so.
    expect(h.reads).toEqual([]);
    const sent = JSON.stringify(h.calls[0]?.messages);
    expect(sent).not.toContain('BODY OF gone/old.md');
    // The message as first sent held the body: the turn is rebuilt, not replayed as sent.
    expect(sent).not.toContain('OLD BODY');
    expect(sent).toContain('FILE (open/a.md): [named only: Markdown note]');
    expect(sent).toContain('[attachment gone/old.md is left out here: its folder is on the Deny list]');
  });

  it('point 11: with lists that cannot be read, an unflagged turn of a conversation that carried files is refused; a flagged one runs', async () => {
    const h = harness();
    const first = await h.engine.ask(askRequest({ question: 'q', extraFiles: [{ path: 'open/a.md', body: 'A', vaultId: 'v1' }] }));
    h.state.workspaces = null;
    h.state.config = UNFLAGGED;
    h.calls.length = 0;
    await expect(h.engine.ask(askRequest({ question: 'and now?', chatPath: first.chatPath }))).rejects.toThrow(`catalog: ${UNCHECKED_KEY}`);
    expect(h.calls).toEqual([]);
    h.state.config = FLAGGED;
    await h.engine.ask(askRequest({ question: 'and now?', chatPath: first.chatPath }));
    expect(h.calls.length).toBeGreaterThan(0);
  });
});
