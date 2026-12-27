import { describe, expect, it } from 'vitest';
import { ChatEngine, type ChatEnginePorts } from './chat-engine';
import { BOUND_KEY, EXTERNAL_BOUND, MEMORY_LINE_BOUND } from './conversation-binding';
import { parseChatNote, selectionBlock } from '../../../shared/conversation';
import { VaultChatNoteStore } from '../../../shared/conversation/vault-store';
import type { AskRequest } from '../shared/ask';
import { askFromTurn } from '../shared/ask-turn';
import type { ChatMessage, LlmCapabilities, LlmChatResult, ToolCallEvent } from '../../../shared/llm';
import type { AppConfig } from '../../../shared/app-config';
import type { CompanionLayersProvider } from '../../../shared/plugin-api';
import type { AccessWorkspace } from '../../../shared/vault-tools';
import { DEFAULT_APP_CONFIG } from '../../../shared/config/defaults';

/**
 * The chat engine's wiring of the conversation binding (ADR-0141), end to end: M3 (`vetExternalCall`)
 * and M2 (the companion's `propose`) refuse once the conversation is bound — before this turn, or by a Private read the
 * host reports in it (`vaultToolsReadPrivate`) — and not before; H-a / M-a: every new owner turn is stamped
 * (`meta.selection`: the file, or `'none'`), and a desk turn's selection names its file (`askFromTurn`); H3: the
 * companion's journal can bind the conversation too.
 */
const CANARY = 'CANARY-MARKS-0c4e';
const VAULTS = [{ id: 'v1', name: 'Home', active: true }] as const;
const WORKSPACES: AccessWorkspace[] = [{ active: true, pia: { default: 'open', folders: { 'main/private': 'local' } }, sources: [{ name: 'Home', kind: 'main', vaultId: 'v1' }] }];
const LOCAL: AppConfig = {
  ...DEFAULT_APP_CONFIG,
  llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, provider: 'openai-compat', model: 'm1', baseUrl: 'http://127.0.0.1:1234/v1', mayReadPrivate: true },
  tools: { ...DEFAULT_APP_CONFIG.tools, webFetch: { enabled: true, approval: 'ask', searchForms: false }, servers: [] },
};
const CAPS: LlmCapabilities = { tools: true, streaming: false, sessions: true, modelListing: false, imageAttachments: false };
const SEARCH = JSON.stringify({ query: 'plan' });

type Options = Record<string, unknown> & {
  onToolEvent?: (event: ToolCallEvent) => void;
  onToolCall?: (name: string, argsJson: string) => Promise<string>;
  vetExternalCall?: (name: string, argsJson: string) => string | null;
  vaultToolsReadPrivate?: (call: { name: string; argsJson: string }) => void;
};

function askRequest(overrides: Partial<AskRequest>): AskRequest {
  return { question: 'q', note: null, extraFiles: [], images: [], chatPath: null, noteKey: null, vaultIds: ['v1'], web: true, ...overrides };
}

function harness(script: (options: Options, seen: unknown[]) => Promise<void>, answer = 'Answer.') {
  const files = new Map<string, string>();
  const store = new VaultChatNoteStore({
    read: async (path) => files.get(path) ?? Promise.reject(new Error(`missing ${path}`)),
    writeAnnounced: async (path, content) => void files.set(path, content),
    listMarkdownFiles: async () => [...files.keys()],
  });
  const seen: unknown[] = [];
  const outbound: string[] = [];
  const companionCalls: unknown[] = [];
  const companion: CompanionLayersProvider = {
    layers: async (view?: unknown) => (companionCalls.push({ layers: view }), []),
    propose: async () => ({ ok: true }),
    tools: [{ name: 'propose', description: 'Propose a memory line.', parameters: { type: 'object', properties: {} } }, { name: 'journal_read', description: 'Read a day.', parameters: { type: 'object', properties: {} } }],
    call: async (name: string, args: Readonly<Record<string, unknown>>, view?: unknown) => (companionCalls.push({ name, view }), `ran ${name}`),
    readOnlyPaths: () => [],
  } as CompanionLayersProvider;
  const ports: ChatEnginePorts = {
    readVaultText: async () => null,
    listVaults: async () => VAULTS,
    workspaces: async () => WORKSPACES,
    resolveAssetPath: () => null,
    picturesOf: async () => [],
    pagesOf: async () => [],
    onDelta: () => undefined,
    onReasoning: () => undefined,
    onToolEvent: () => undefined,
    tasksTool: () => null,
    templateTools: () => null,
    companion: () => companion,
  };
  const config = { now: LOCAL };
  const engine = new ChatEngine(
    store,
    () => config.now,
    async (messages: readonly ChatMessage[], raw) => {
      outbound.push(JSON.stringify(messages));
      const options = (raw ?? {}) as Options;
      if (options.onToolCall !== undefined) {
        await script(options, seen);
      }
      const trace: ChatMessage[] = [
        { role: 'assistant', content: null, tool_calls: [{ id: 't1', type: 'function', function: { name: 'vault_search', arguments: SEARCH } }] },
        { role: 'tool', tool_call_id: 't1', content: 'No sections match.' },
      ];
      const result: LlmChatResult = { text: answer, toolTrace: trace };
      return result;
    },
    () => CAPS,
    ports,
  );
  return { engine, files, seen, companionCalls, outbound, config };
}

const turnsOf = (files: Map<string, string>, path: string) => parseChatNote(files.get(path)!).turns;

describe('M3 and M2: the web and a memory line are refused once the conversation is bound', () => {
  it('nothing is refused before the read; after the host reports a Private read, the web call and propose are', async () => {
    const h = harness(async (options, seen) => {
      seen.push(options.vetExternalCall?.('web_fetch', '{"url":"https://example.com"}') ?? null);
      options.vaultToolsReadPrivate?.({ name: 'vault_read', argsJson: JSON.stringify({ path: 'private/p.md' }) });
      seen.push(options.vetExternalCall?.('web_fetch', `{"url":"https://example.com/?q=${CANARY}"}`) ?? null);
      seen.push(await options.onToolCall!('propose', JSON.stringify({ kind: 'memoryLine', text: CANARY })));
    });
    const result = await h.engine.ask(askRequest({ question: 'read it' }));
    expect(h.seen).toEqual([null, EXTERNAL_BOUND, MEMORY_LINE_BOUND]);
    expect(h.companionCalls.filter((call) => (call as { name?: string }).name === 'propose')).toEqual([]);
    expect(turnsOf(h.files, result.chatPath).find((turn) => turn.role === 'assistant')?.meta.localOnly).toBe(true);
  });

  it('a turn of a conversation bound before it refuses the web from its first call', async () => {
    let bound = false;
    const h = harness(async (options, seen) => {
      if (!bound) {
        options.vaultToolsReadPrivate?.({ name: 'vault_search', argsJson: SEARCH });
        return;
      }
      seen.push(options.vetExternalCall?.('web_fetch', '{}') ?? null);
    });
    const first = await h.engine.ask(askRequest({ question: 'find the plan' }));
    bound = true;
    await h.engine.ask(askRequest({ question: 'and then?', chatPath: first.chatPath }));
    expect(h.seen).toEqual([EXTERNAL_BOUND]);
    // The prompt says the same: no web tool named, and the reason is the private notes, not the button.
    const prompt = JSON.stringify(h.outbound[h.outbound.length - 1]);
    expect(prompt).toContain('The web: closed in this conversation, because private notes were read in it');
    expect(prompt).not.toMatch(/web_search|web_fetch/);
  });

  it('a model that may not read Private (a -cloud id), chosen meanwhile, is refused in a bound conversation', async () => {
    const h = harness(async (options) => options.vaultToolsReadPrivate?.({ name: 'vault_read', argsJson: '{}' }), `The plan is ${CANARY}.`);
    const first = await h.engine.ask(askRequest({ question: 'find the plan' }));
    const sent = h.outbound.length;
    h.config.now = { ...LOCAL, llm: { ...LOCAL.llm, model: 'm1-cloud' } };
    await expect(h.engine.ask(askRequest({ question: 'and then?', chatPath: first.chatPath }))).rejects.toThrow(BOUND_KEY);
    expect(h.outbound.length).toBe(sent);
  });
});

describe('H-a and M-a: the owner’s turn records its selection’s file, or that it quotes none', () => {
  it('writes the selection’s file, and the stamp `none` on a turn without one', async () => {
    const h = harness(async () => undefined);
    const first = await h.engine.ask(askRequest({ question: 'explain', selection: 'a passage', selectionIn: { path: 'open/a.md', vaultId: 'v1' } }));
    await h.engine.ask(askRequest({ question: '> my own quote\n\nand this?', chatPath: first.chatPath }));
    const owners = turnsOf(h.files, first.chatPath).filter((turn) => turn.role === 'user');
    expect(owners.map((turn) => turn.meta.selection)).toEqual([{ path: 'open/a.md', vault: 'v1' }, 'none']);
  });

  it('a desk turn’s selection names its file and vault (askFromTurn)', () => {
    const block = selectionBlock('a passage', 'private/p.md', 'v1');
    const request = askFromTurn({ turnId: 't', conversation: { id: null }, text: 'Hi', blocks: [block] });
    expect(request.selection).toBe('a passage');
    expect(request.selectionIn).toEqual({ path: 'private/p.md', vaultId: 'v1' });
  });
});

describe('H2: a companion’s read binds the conversation', () => {
  it('hands the layers and journal_read the way to say so', async () => {
    const h = harness(async (options) => {
      await options.onToolCall!('journal_read', JSON.stringify({ day: '2026-12-20' }));
    });
    await h.engine.ask(askRequest({ question: 'what did I do?' }));
    expect(h.companionCalls).toContainEqual({ layers: { readPrivate: expect.any(Function) } });
    expect(h.companionCalls).toContainEqual({ name: 'journal_read', view: { readPrivate: expect.any(Function) } });
  });
});
