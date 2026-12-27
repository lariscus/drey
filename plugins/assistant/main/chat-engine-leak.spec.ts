import { describe, expect, it } from 'vitest';
import { ChatEngine, type ChatEnginePorts } from './chat-engine';
import { BOUND_KEY, BUILD_BOUND } from './conversation-binding';
import { VaultChatNoteStore } from '../../../shared/conversation/vault-store';
import type { AskRequest } from '../shared/ask';
import type { ChatMessage, LlmCapabilities, LlmChatResult, ToolCallEvent } from '../../../shared/llm';
import type { AppConfig } from '../../../shared/app-config';
import type { AccessWorkspace } from '../../../shared/vault-tools';
import { DEFAULT_APP_CONFIG } from '../../../shared/config/defaults';

/**
 * The access review's end-to-end leak test for the Assistant's note chat, under the conversation binding
 * (ADR-0141): a canary in a Private note and one in a Deny note. A connection with the flag gets the
 * Private note attached with a quoted selection of it and asks the crew to build; then a connection without the flag
 * takes the next turn — it is refused before any call, so the canaries are in nothing handed to it. Also points 7 (the
 * selection goes where its note goes) and 11 (unreadable access lists fail closed).
 */

const LOCAL_CANARY = 'CANARY-LOCAL-5d1e';
const DENY_CANARY = 'CANARY-DENY-0b7f';
const VAULTS = [{ id: 'v1', name: 'Home', active: true }] as const;
const WORKSPACES: AccessWorkspace[] = [
  { active: true, pia: { default: 'open', folders: { 'main/private': 'local', 'main/secret': 'none' } }, sources: [{ name: 'Home', kind: 'main', vaultId: 'v1' }] },
];

const config = (baseUrl: string): AppConfig => ({
  ...DEFAULT_APP_CONFIG,
  llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, provider: 'openai-compat', model: 'm1', baseUrl, mayReadPrivate: baseUrl.startsWith('http://127.0.0.1') },
  tools: { ...DEFAULT_APP_CONFIG.tools, webFetch: { enabled: false, approval: 'ask', searchForms: false }, servers: [] },
});
const LOCAL = config('http://127.0.0.1:1234/v1');
const HOSTED = config('https://models.example.com/v1');
const CAPS: LlmCapabilities = { tools: true, streaming: false, sessions: true, modelListing: false, imageAttachments: false };

const PRIVATE_NOTE = { path: 'private/health.md', body: `Diagnosis: ${LOCAL_CANARY}.`, vaultId: 'v1' };
const DENIED_NOTE = { path: 'secret/s.md', body: `Denied: ${DENY_CANARY}.`, vaultId: 'v1' };

function askRequest(overrides: Partial<AskRequest>): AskRequest {
  return { question: 'q', note: null, extraFiles: [], images: [], chatPath: null, noteKey: null, vaultIds: [], web: false, ...overrides };
}

/** One recorded read of the Local only note: what makes an older turn count as reading it. */
const TRACE: ChatMessage[] = [
  { role: 'assistant', content: null, tool_calls: [{ id: 't1', type: 'function', function: { name: 'vault_read', arguments: JSON.stringify({ path: PRIVATE_NOTE.path }) } }] },
  { role: 'tool', tool_call_id: 't1', content: 'read' },
];

type Call = { messages: readonly ChatMessage[]; options: Record<string, unknown> };
type Options = Record<string, unknown> & { onToolEvent?: (event: ToolCallEvent) => void; onToolCall?: (name: string, argsJson: string) => Promise<string> };

function harness(workspaces: () => Promise<readonly AccessWorkspace[]> = async () => WORKSPACES) {
  const files = new Map<string, string>();
  const store = new VaultChatNoteStore({
    read: async (path) => files.get(path) ?? Promise.reject(new Error(`missing ${path}`)),
    writeAnnounced: async (path, content) => void files.set(path, content),
    listMarkdownFiles: async () => [...files.keys()],
  });
  const calls: Call[] = [];
  const built: string[] = [];
  const toolAnswers: string[] = [];
  const state = { config: LOCAL, answer: 'Answer.', act: false };
  const ports: ChatEnginePorts = {
    readVaultText: async (path) => (path === PRIVATE_NOTE.path ? PRIVATE_NOTE.body : path === DENIED_NOTE.path ? DENIED_NOTE.body : null),
    listVaults: async () => VAULTS,
    workspaces,
    resolveAssetPath: () => null,
    picturesOf: async () => [],
    pagesOf: async () => [],
    onDelta: () => undefined,
    onReasoning: () => undefined,
    onToolEvent: () => undefined,
    tasksTool: () => null,
    templateTools: () => null,
    build: async (request) => {
      built.push(JSON.stringify(request));
      return { ok: true, ticket: 'T-0001', started: true };
    },
  };
  const engine = new ChatEngine(
    store,
    () => state.config,
    async (messages, raw) => {
      const options = (raw ?? {}) as Options;
      calls.push({ messages, options });
      if (state.act && options.onToolCall !== undefined) {
        // The model reads the Local only note with a tool, then asks the crew to build from it.
        const args = JSON.stringify({ path: PRIVATE_NOTE.path });
        options.onToolEvent?.({ phase: 'start', id: 't1', name: 'vault_read', argsJson: args });
        toolAnswers.push(await options.onToolCall('build', JSON.stringify({ order: `Build ${LOCAL_CANARY}` })));
      }
      const result: LlmChatResult = { text: state.answer, sessionRef: 'session-1', toolTrace: TRACE };
      return result;
    },
    () => CAPS,
    ports,
  );
  return { engine, files, calls, built, toolAnswers, state };
}

const textOf = (calls: readonly Call[]): string => calls.map((call) => JSON.stringify(call.messages) + JSON.stringify(call.options)).join('\n');

describe('the Assistant chat leaks no Private or Deny content to a connection without the flag (access review, end to end)', () => {
  it('a flagged turn quotes the canary, the crew gets nothing, and the unflagged turn after it is refused before any call', async () => {
    const h = harness();
    h.state.answer = `The note says ${LOCAL_CANARY}.`;
    h.state.act = true;
    const first = await h.engine.ask(
      askRequest({ question: 'what does it say?', note: PRIVATE_NOTE, selection: `Diagnosis: ${LOCAL_CANARY}`, extraFiles: [DENIED_NOTE], noteKey: 'v1::private/health.md', crew: 'elsewhere', crewAnswer: 'The crew is elsewhere.' }),
    );
    expect(textOf(h.calls)).toContain(LOCAL_CANARY);
    expect(textOf(h.calls)).not.toContain(DENY_CANARY);
    // Point 9: the build of a bound conversation is refused with the plain sentence; the crew got nothing.
    expect(h.toolAnswers).toEqual([BUILD_BOUND]);
    expect(h.built).toEqual([]);

    h.state.config = HOSTED;
    h.state.act = false;
    h.state.answer = 'Answer.';
    h.calls.length = 0;
    await expect(h.engine.ask(askRequest({ question: 'and now?', chatPath: first.chatPath }))).rejects.toThrow(BOUND_KEY);
    expect(h.calls).toEqual([]);
  });

  it('point 7: a hosted model gets neither a Local only note nor the selection quoted from it, live or replayed', async () => {
    const h = harness();
    h.state.config = HOSTED;
    const first = await h.engine.ask(askRequest({ question: 'explain this', note: PRIVATE_NOTE, selection: `Diagnosis: ${LOCAL_CANARY}`, noteKey: 'v1::private/health.md' }));
    expect(textOf(h.calls)).not.toContain(LOCAL_CANARY);
    // With the note chip off, the doc key names the note the selection is from.
    h.calls.length = 0;
    await h.engine.ask(askRequest({ question: 'and this?', chatPath: first.chatPath, selection: `More: ${LOCAL_CANARY}`, noteKey: 'v1::private/health.md' }));
    expect(textOf(h.calls)).not.toContain(LOCAL_CANARY);
  });

  it('point 11: access lists that cannot be read offer no vault or repository tool and push no file', async () => {
    const h = harness();
    h.state.config = HOSTED;
    const first = await h.engine.ask(askRequest({ question: 'list my notes', vaultIds: ['v1'] }));
    const broken = harness(async () => Promise.reject(new Error('workspace file unreadable')));
    for (const [path, text] of h.files) {
      broken.files.set(path, text);
    }
    broken.state.config = HOSTED;
    // What the first answer's tools read cannot be judged, so that chat does not go on.
    await expect(broken.engine.ask(askRequest({ question: 'and now?', chatPath: first.chatPath, vaultIds: ['v1'] }))).rejects.toThrow('history_unchecked');
    await broken.engine.ask(askRequest({ question: 'and now?', note: { ...PRIVATE_NOTE }, vaultIds: ['v1'] }));
    const ask = broken.calls.find((call) => Object.keys(call.options).length > 0)!;
    expect(ask.options['vaultTools']).toBeUndefined();
    expect(ask.options['repoTools']).toBeUndefined();
    expect(textOf(broken.calls)).not.toContain(LOCAL_CANARY);
  });
});
