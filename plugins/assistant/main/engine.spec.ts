import { ChatEngine } from './chat-engine';
import type { ConversationTitleRequest } from '../../../shared/conversation';
import { VaultChatNoteStore } from '../../../shared/conversation/vault-store';
import { parseChatNote } from '../shared/chat-note';
import type { SeenDocument } from './document-seen-store';
import {
  TASKS_LIST_SPEC,
  hydrateTaskRecords,
  matchTasksInAnswer,
  runTasksListTool,
  taskArgsCarryScopeRestriction,
} from './tasks-tool';
import { DEFAULT_APP_CONFIG, normalizeAppConfig, AppConfig } from '../../../shared/app-config';
import type { LlmChatResult, ChatMessage, LlmCapabilities, ToolSpec } from '../../../shared/llm';
import type { SdkTaskRecord } from '../../../shared/plugin-api';

/**
 * Specs for the assistant plugin's engines (`plugins/assistant/main/`).
 * Since ADR-0048 the ask flow lives in `chat-engine.ts` (chat notes +
 * full-history replay, the bug-10(b) resolution). The Angular runner ignores `plugins/**`, so plugin
 * specs live here and import the plugin sources.
 */

const DOC = '# Titel\n\nEin Absatz.\n';

// -- chat engine (ADR-0048: chat notes + full replay) -----------------------

interface ChatCall {
  messages: ChatMessage[];
  opts: Record<string, unknown>;
}

interface ChatHarness {
  engine: ChatEngine;
  calls: ChatCall[];
  /** req-874: what the engine handed the base's title service (`ctx.conversations.titles`). */
  titleRequests: ConversationTitleRequest[];
  files: Map<string, string>;
  deltas: Array<{ taskId: string; text: string }>;
  reasonings: Array<{ taskId: string; text: string }>;
  /** The tasks_list tool the harness offers (null = none); replaced per test. */
  tasksTool: {
    spec: ToolSpec;
    run(argsJson: string): Promise<string>;
    query(opts?: { includeDone?: boolean; vaultId?: string }): Promise<readonly SdkTaskRecord[]>;
  } | null;
  setConfig(patch: Partial<AppConfig['llm']>): void;
  /** The live config object the engine reads -- tests flip tool groups on it. */
  config: AppConfig;
  setCapabilities(caps: Partial<LlmCapabilities>): void;
  /** A new engine over the same chat notes: the app was restarted, nothing remembered in memory. */
  restart(): void;
  /** req-674: the seen-document store, keyed `vault|chat`. */
  seen: Map<string, SeenDocument>;
}

function chatHarness(
  reply: (call: ChatCall, index: number) => LlmChatResult | Error | Promise<LlmChatResult> = () => ({
    text: 'Antwort.',
  }),
  options: { llm?: boolean; mcp?: boolean } = {},
): ChatHarness {
  const calls: ChatCall[] = [];
  const titleRequests: ConversationTitleRequest[] = [];
  const deltas: Array<{ taskId: string; text: string }> = [];
  const reasonings: Array<{ taskId: string; text: string }> = [];
  const files = new Map<string, string>();
  const store = new VaultChatNoteStore({
    read: async (path) => {
      const content = files.get(path);
      if (content === undefined) {
        throw new Error(`missing ${path}`);
      }
      return content;
    },
    writeAnnounced: async (path, content) => {
      files.set(path, content);
      return 0;
    },
    listMarkdownFiles: async () => [...files.keys()],
  });

  const llmConfig: AppConfig['llm'] = {
    ...DEFAULT_APP_CONFIG.llm,
    enabled: options.llm !== false,
    model: 'glm-4.7',
  };
  const config: AppConfig = {
    ...normalizeAppConfig({ ...DEFAULT_APP_CONFIG, llm: llmConfig }),
    // The vault tool group (ADR-0063) -- `mcp.enabled` no longer steers
    // the assistant.
    tools: {
      ...structuredClone(DEFAULT_APP_CONFIG.tools),
      vault: { write: 'confirm' },
    },
  };

  const capabilities: LlmCapabilities = {
    tools: true,
    streaming: true,
    sessions: false,
    modelListing: true,
    imageAttachments: false,
  };

  const harness: ChatHarness = {
    engine: undefined as never,
    calls,
    titleRequests,
    files,
    deltas,
    reasonings,
    tasksTool: null,
    setConfig(patch) {
      Object.assign(config.llm, patch);
    },
    config,
    setCapabilities(caps) {
      Object.assign(capabilities, caps);
    },
    restart: () => undefined,
    seen: new Map(),
  };

  const makeEngine = (): ChatEngine => new ChatEngine(
    store,
    () => config,
    async (messages, opts) => {
      const call: ChatCall = { messages: [...messages], opts: opts ?? {} };
      const index = calls.length;
      calls.push(call);
      if (opts?.onDelta !== undefined) {
        opts.onDelta('Teil');
      }
      const result = await reply(call, index);
      if (result instanceof Error) {
        throw result;
      }
      // Mirrors the loop: a round's reasoning forwards as it streams.
      if (opts?.onReasoning !== undefined && result.reasoning !== undefined) {
        opts.onReasoning(result.reasoning);
      }
      return result;
    },
    () => capabilities,
    {
      // req-874: the base's title service, recorded — its own behaviour is `electron/conversation/title-service.spec.ts`'s.
      titles: {
        afterFirstExchange: async (request) => {
          titleRequests.push(request);
          return 'titled';
        },
      },
      readVaultText: async (path) => (path === 'daily/a.md' || path === 'a.md' ? '# A body' : null),
      listVaults: async () => [{ id: 'v1', name: 'Notes', active: true }],
      resolveAssetPath: (path) => (path === 'attachments/pic.png' ? `C:/abs/${path}` : null),
      pagesOf: async () => [],
      picturesOf: async (paths) => paths.map(() => ({ kind: 'image' as const, mediaType: 'image/png', base64: 'xjaf=' })),
      onDelta: (taskId, text) => deltas.push({ taskId, text }),
      onReasoning: (taskId, text) => reasonings.push({ taskId, text }),
      onToolEvent: () => undefined,
      tasksTool: () => harness.tasksTool,
      // The template tools would change the prompt shape in every ASK
      // below (SDK 1.14); these tests pin the pre-template prompts.
      templateTools: () => null,
      // req-674: what a chat's last turn saw of the document, in memory (survives a restart, as the file does).
      activeVaultId: async () => 'v1',
      seenDocuments: {
        read: async (vaultId, chatPath) => harness.seen.get(`${vaultId}|${chatPath}`) ?? null,
        write: async (vaultId, chatPath, seen) => void harness.seen.set(`${vaultId}|${chatPath}`, seen),
      },
    },
  );
  harness.engine = makeEngine();
  harness.restart = () => {
    harness.engine = makeEngine();
  };

  return harness;
}

const ASK = {
  question: 'Worum geht es?',
  note: { path: 'a.md', body: DOC } as const,
  extraFiles: [] as { path: string; body: string }[],
  images: [] as string[],
  chatPath: null as string | null,
  noteKey: 'v1::a.md' as string | null,
  vaultIds: [] as string[],
  web: false,
};

describe('assistant plugin chat engine — persistence (bug-10b)', () => {
  it('creates a chat note on a null chatPath and persists both turns', async () => {
    const h = chatHarness();
    const { chatPath, outcome } = await h.engine.ask(ASK, 'task-1');

    expect(outcome).toEqual({ kind: 'answer', text: 'Antwort.' });
    expect(chatPath).toMatch(/^chats\/\d{4}\/\d{2}\/\d{4}-\d{2}-\d{2}-worum-geht-es\.md$/);
    const view = parseChatNote(h.files.get(chatPath)!);
    expect(view.frontmatter.kind).toBe('chat');
    expect(view.frontmatter.model).toBe('glm-4.7');
    // The chat is bound to the focused document (the `noteKey` doc key).
    expect(view.frontmatter.note).toBe('v1::a.md');
    expect(view.turns).toHaveLength(2);
    expect(view.turns[0]).toMatchObject({ role: 'user', text: 'Worum geht es?' });
    expect(view.turns[1]).toMatchObject({ role: 'assistant', text: 'Antwort.' });
    expect(view.turns[1].meta.model).toBe('glm-4.7');
    expect(view.turns[1].meta.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('a null noteKey creates an unbound chat (no note: frontmatter)', async () => {
    const h = chatHarness();
    const { chatPath } = await h.engine.ask({ ...ASK, noteKey: null });
    const view = parseChatNote(h.files.get(chatPath)!);
    expect(view.frontmatter.note).toBeNull();
  });

  it('continues the given chatPath and full-replays the persisted history', async () => {
    const h = chatHarness();
    const first = await h.engine.ask(ASK);
    await h.engine.ask({ ...ASK, question: 'Und noch eine Frage?', chatPath: first.chatPath });

    expect(h.calls).toHaveLength(2);
    const second = h.calls[1].messages;
    // Full replay: system + prior user/assistant + the new question.
    expect(second).toHaveLength(4);
    // req-349, req-674: the prior user turn replays as it was kept — its words and blocks, the
    // document named in one line; the call carries the document once, in the newest message.
    expect(second[1].role).toBe('user');
    expect(second[1].content).toContain('Worum geht es?');
    expect(second[1].content).toContain('DOCUMENT (a.md): [not repeated here');
    expect(second[1].content).not.toContain(DOC);
    expect(second[2]).toMatchObject({ role: 'assistant', content: 'Antwort.' });
    expect(second[3].content).toContain('Und noch eine Frage?');
    expect(second[3].content).toContain(`DOCUMENT (a.md):\n${DOC}`);
    expect(second.filter((m) => (m.content ?? '').includes(DOC))).toHaveLength(1);
  });

  it('req-674: after a restart the replay names the document instead of re-reading it per turn', async () => {
    const h = chatHarness();
    const first = await h.engine.ask(ASK);
    await h.engine.ask({ ...ASK, question: 'Zwei?', chatPath: first.chatPath });
    h.restart();
    await h.engine.ask({ ...ASK, question: 'Drei?', chatPath: first.chatPath });
    const third = h.calls[2].messages;
    expect(third.filter((m) => m.role === 'user' && (m.content ?? '').includes('# A body'))).toHaveLength(0);
    expect(third.filter((m) => (m.content ?? '').includes('DOCUMENT (a.md): [not repeated here'))).toHaveLength(2);
    expect(third.filter((m) => (m.content ?? '').includes(DOC))).toHaveLength(1);
  });

  it("req-674: the owner's changes since the last turn ride the next turn as a diff, before the document", async () => {
    const h = chatHarness();
    const before = '# Nuts\n\n## Goals\n\nOne level.\n\n## Risks\n\nScope.\n';
    const first = await h.engine.ask({ ...ASK, note: { path: 'a.md', body: before } });
    expect(h.calls[0].messages.at(-1)?.content).not.toContain('CHANGES SINCE YOUR LAST TURN');
    expect(h.seen.get(`v1|${first.chatPath}`)).toEqual({ path: 'a.md', text: before, turns: 2 });
    const after = before.replace('One level.', 'Three levels.');
    await h.engine.ask({ ...ASK, question: 'Passt das?', chatPath: first.chatPath, note: { path: 'a.md', body: after } });
    const message = h.calls[1].messages.at(-1)?.content ?? '';
    expect(message).toContain('CHANGES SINCE YOUR LAST TURN (a.md)');
    expect(message).toContain('## Goals — changed');
    expect(message).toContain('-One level.');
    expect(message).toContain('+Three levels.');
    expect(message).not.toContain('## Risks — ');
    expect(message.indexOf('CHANGES SINCE')).toBeLessThan(message.indexOf('DOCUMENT (a.md):'));
    // Unchanged on the third turn: no block; the second turn's diff stays in the history (it is the conversation).
    await h.engine.ask({ ...ASK, question: 'Und?', chatPath: first.chatPath, note: { path: 'a.md', body: after } });
    const third = h.calls[2].messages;
    expect(third.at(-1)?.content).not.toContain('CHANGES SINCE');
    expect(third.some((m) => m.role === 'user' && (m.content ?? '').includes('+Three levels.'))).toBe(true);
  });

  it('compares with nothing when the turn that saw the document was taken back', async () => {
    const h = chatHarness();
    const first = await h.engine.ask({ ...ASK, note: { path: 'a.md', body: '# A\n\nOne.\n' } });
    // Two more turns stood there when it was kept, and the chat was cut back since.
    h.seen.set(`v1|${first.chatPath}`, { path: 'a.md', text: '# A\n\nTwo.\n', turns: 4 });
    await h.engine.ask({ ...ASK, question: 'Und?', chatPath: first.chatPath, note: { path: 'a.md', body: '# A\n\nOne.\n' } });
    expect(h.calls[1].messages.at(-1)?.content).not.toContain('CHANGES SINCE');
  });

  it('req-674: no diff against a different note', async () => {
    const h = chatHarness();
    const first = await h.engine.ask({ ...ASK, question: 'Und der Text?' });
    await h.engine.ask({ ...ASK, question: 'andere', chatPath: first.chatPath, note: { path: 'b.md', body: 'other' } });
    expect(h.calls[1].messages.at(-1)?.content).not.toContain('CHANGES SINCE');
  });

  it('replay is NOT capped — many exchanges all ride along', async () => {
    const h = chatHarness();
    let current: string | null = null;
    for (let i = 0; i < 20; i++) {
      const result = await h.engine.ask({ ...ASK, question: `Frage ${i}`, chatPath: current });
      current = result.chatPath;
    }
    // The last call replays the 19 completed exchanges (38 turns) plus
    // system + the new question = 40. Nothing is capped.
    expect(h.calls[h.calls.length - 1].messages).toHaveLength(40);
  });

  it('persists the tool trace as drey-tool entries and replays real tool pairs', async () => {
    const HITS = '1 matching line for "nuss":\n\nnotes/a.md\n  1: nuss';
    const h = chatHarness((call, index) =>
      index === 0
        ? {
            text: 'Mit Werkzeug gefunden.',
            toolTrace: [
              {
                role: 'assistant',
                content: null,
                tool_calls: [
                  {
                    id: 't1',
                    type: 'function',
                    function: { name: 'vault_search', arguments: '{"query":"nuss"}' },
                  },
                ],
              },
              { role: 'tool', tool_call_id: 't1', content: HITS },
            ],
          }
        : { text: 'ok' },
    );
    const first = await h.engine.ask(ASK);
    // Chip off: the vault tools reach the attached note and nothing else.
    expect(h.calls[0].opts).toMatchObject({ vaultTools: true, vaultToolsScope: [] });
    await h.engine.ask({ ...ASK, question: 'Weiter?', chatPath: first.chatPath }, 'task-9');

    // The second call replays the tool loop as real message pairs (the
    // old sidecar lost them entirely — bug-10(b)).
    const second = h.calls[1].messages;
    expect(second[2]).toMatchObject({
      role: 'assistant',
      content: null,
    });
    expect((second[2] as { tool_calls?: unknown }).tool_calls).toHaveLength(1);
    expect(second[3]).toMatchObject({ role: 'tool', tool_call_id: 't1', content: HITS });
    expect(second[4]).toMatchObject({ role: 'assistant', content: 'Mit Werkzeug gefunden.' });
  });

  it('forwards deltas and images per capability', async () => {
    const h = chatHarness();
    h.setCapabilities({ imageAttachments: true });
    await h.engine.ask({ ...ASK, vaultIds: ['v1'], images: ['attachments/pic.png'] }, 'task-5');

    expect(h.deltas).toEqual([{ taskId: 'task-5', text: 'Teil' }]);
    expect(h.calls[0].opts).toMatchObject({ vaultTools: true });
    expect(h.calls[0].opts['attachments']).toEqual([
      { kind: 'image', mediaType: 'image/png', base64: 'xjaf=' },
    ]);
  });

  it('the output-limit setting rides the ask (D-108): the set value, or the shared default', async () => {
    const h = chatHarness();
    await h.engine.ask(ASK, 'task-8');
    // The setting is null here — the shared default (16384) replaces the
    // provider's own 4096 fallback, which a thinking model spent on its
    // reasoning alone.
    expect(h.calls[0].opts['maxOutputTokens']).toBe(16384);

    h.setConfig({ maxOutputTokens: 4096 });
    await h.engine.ask(ASK, 'task-9');
    expect(h.calls[1].opts['maxOutputTokens']).toBe(4096);
  });

  it('forwards and persists the model reasoning, never as reply text (req-371)', async () => {
    const h = chatHarness(() => ({
      text: 'Antwort.',
      reasoning: 'Erst der Gedanke, dann die Antwort.',
    }));
    const { chatPath, outcome } = await h.engine.ask(ASK, 'task-6');

    expect(outcome).toEqual({ kind: 'answer', text: 'Antwort.' });
    expect(h.reasonings).toEqual([{ taskId: 'task-6', text: 'Erst der Gedanke, dann die Antwort.' }]);
    const view = parseChatNote(h.files.get(chatPath)!);
    expect(view.turns[1].thinking).toBe('Erst der Gedanke, dann die Antwort.');
    expect(view.turns[1].text).toBe('Antwort.');
    // A follow-up never replays the thinking to the model.
    await h.engine.ask({ ...ASK, question: 'Weiter?', chatPath }, 'task-7');
    const replay = h.calls[1].messages;
    for (const message of replay) {
      expect(message.content ?? '').not.toContain('Erst der Gedanke');
    }
  });

  it('tool groups (ADR-0063): a group that is off rides neither the call nor the prompt', async () => {
    const h = chatHarness();
    h.tasksTool = {
      spec: { name: 'tasks_list', description: 'd', parameters: { type: 'object', properties: {} } },
      run: async () => '',
      query: async () => [],
    };
    await h.engine.ask({ ...ASK, note: null });
    expect((h.calls[0].opts['tools'] as { name: string }[]).map((t) => t.name)).toEqual(['tasks_list', 'question', 'needs_web']); // req-810: the question card rides every composer turn
    expect(h.calls[0].opts['vaultTools']).toBeUndefined();
    expect(h.calls[0].opts['externalTools']).toBeUndefined();

    h.config.tools.tasks.enabled = false;
    await h.engine.ask({ ...ASK, note: null });
    expect((h.calls[1].opts['tools'] as { name: string }[]).map((t) => t.name)).toEqual(['question', 'needs_web']); // req-810: the question card still rides
    expect(h.calls[1].messages[0].content).not.toContain('tasks_list');
  });

  it('the Web chip (milestone 79): external tools ride only while it is on, and the prompt names what Settings switched on', async () => {
    const h = chatHarness();
    h.config.tools.webFetch.enabled = true;
    await h.engine.ask({ ...ASK });
    expect(h.calls[0].opts['externalTools']).toBeUndefined();
    expect(h.calls[0].messages[0].content).not.toContain('web_fetch');

    h.config.tools.webSearch.enabled = true;
    await h.engine.ask({ ...ASK, web: true });
    expect(h.calls[1].opts).toMatchObject({ externalTools: true });
    expect(h.calls[1].messages[0].content).toContain('- web_search and web_fetch');
    expect(h.calls[1].messages[0].content).not.toContain('mcp__');

    // Nothing switched on in Settings: the chip alone attaches nothing.
    h.config.tools.webFetch.enabled = false;
    h.config.tools.webSearch.enabled = false;
    await h.engine.ask({ ...ASK, web: true });
    expect(h.calls[2].opts['externalTools']).toBeUndefined();
  });

  it('the prompt tells the truth about the web: off for this message, not set up, no tools, and nothing while it is on', async () => {
    const h = chatHarness();
    const web = async (on: boolean): Promise<string> => {
      await h.engine.ask({ ...ASK, web: on });
      return /^The web: .*$/m.exec(h.calls[h.calls.length - 1].messages[0].content ?? '')?.[0] ?? '';
    };
    h.config.tools.webFetch.enabled = false;
    h.config.tools.webSearch.enabled = false;
    expect(await web(false)).toContain('The web: not set up.');
    // Switched on without the key its provider needs: still not set up.
    h.config.tools.webSearch.enabled = true;
    h.config.tools.webSearch.provider = 'brave';
    expect(await web(true)).toContain('The web: not set up.');
    h.config.tools.webSearch.provider = 'duckduckgo';
    expect(await web(false)).toContain('The web: set up, but off for this message: web search.');
    expect(await web(true)).toBe('');
    h.setCapabilities({ tools: false });
    expect(await web(true)).toContain('runs no tools');
  });

  it('external tools (ADR-0063): on with web fetch or a server, with their rules in the prompt', async () => {
    const h = chatHarness();
    h.config.tools.webFetch.enabled = true;
    await h.engine.ask({ ...ASK, web: true });
    expect(h.calls[0].opts).toMatchObject({ externalTools: true });
    // The round budget is the user's setting, applied by the host (ADR-0071).
    expect(h.calls[0].opts['maxToolRounds']).toBeUndefined();
    expect(h.calls[0].messages[0].content).toContain('web_fetch');

    // A provider without a tool loop gets neither the option nor the promise.
    h.setCapabilities({ tools: false });
    await h.engine.ask({ ...ASK, web: true });
    expect(h.calls[1].opts['externalTools']).toBeUndefined();
    expect(h.calls[1].messages[0].content).not.toContain('web_fetch');
  });

  it('the vault write rule reaches the prompt', async () => {
    const h = chatHarness();
    const scoped = { ...ASK, vaultIds: ['v1'] };
    await h.engine.ask(scoped);
    expect(h.calls[0].messages[0].content).toContain('A new file, a move and a deletion are confirmed by the owner in a dialog.');
    h.config.tools.vault.write = 'auto';
    await h.engine.ask(scoped);
    expect(h.calls[1].messages[0].content).toContain('A new file or a move happens at once');
    // Writing switched off: the reading tools stay, and the prompt says so.
    h.config.tools.vault.write = 'off';
    await h.engine.ask(scoped);
    expect(h.calls[2].messages[0].content).toContain(
      'Apart from the document of this conversation you cannot change files in the vault.',
    );
    expect(h.calls[2].opts).toMatchObject({ vaultTools: true });
  });

  it('drops image attachments when the provider lacks the capability', async () => {
    const h = chatHarness();
    h.setCapabilities({ imageAttachments: false });
    await h.engine.ask({ ...ASK, images: ['attachments/pic.png'] });
    expect(h.calls[0].opts['attachments']).toBeUndefined();
  });

  it('after a restart, re-reads note attachments fresh (the chat note keeps paths, not bodies)', async () => {
    const h = chatHarness();
    const first = await h.engine.ask({ ...ASK, note: null, extraFiles: [{ path: 'daily/a.md', body: 'live' }] });
    h.restart();
    await h.engine.ask({ ...ASK, question: 'q2', note: null, extraFiles: [], chatPath: first.chatPath });
    const user = h.calls[1].messages[1];
    expect(user.role).toBe('user');
    expect(user.content).toContain('FILE (daily/a.md):\n# A body');
  });

  it('within a session a past turn replays as it was sent, not re-read', async () => {
    const h = chatHarness();
    const first = await h.engine.ask({ ...ASK, note: null, extraFiles: [{ path: 'daily/a.md', body: 'as sent' }] });
    await h.engine.ask({ ...ASK, question: 'q2', note: null, extraFiles: [], chatPath: first.chatPath });
    expect(h.calls[1].messages[1].content).toBe(h.calls[0].messages[1].content);
    expect(h.calls[1].messages[1].content).toContain('FILE (daily/a.md):\nas sent');
  });
});

describe('assistant plugin chat engine — sessions vs replay', () => {
  function sessionHarness(): ChatHarness {
    const h = chatHarness((call, index) =>
      index === 0 ? { text: 'eins', sessionRef: 'sess-1' } : { text: 'zwei' },
    );
    h.setCapabilities({ sessions: true });
    h.setConfig({ provider: 'claude-code' });
    return h;
  }

  it('a session provider resumes: only the new turn rides, sessionRef passed', async () => {
    const h = sessionHarness();
    const first = await h.engine.ask(ASK);
    expect(h.calls[0].opts['sessionRef']).toBeUndefined();

    await h.engine.ask({ ...ASK, question: 'zweite', chatPath: first.chatPath });
    expect(h.calls[1].opts['sessionRef']).toBe('sess-1');
    // No replay: system + new question only.
    expect(h.calls[1].messages).toHaveLength(2);
  });

  it('a session does not go on over what was said unasked since (ADR-0214)', async () => {
    const h = sessionHarness();
    const { chatPath } = await h.engine.ask(ASK);
    h.files.set(chatPath, `${h.files.get(chatPath)}\n## Assistant\n<!-- drey: {"news":[{"ability":"demo","id":"1","why":"waits"}]} -->\n\nThe plan is ready.\n`);
    await h.engine.ask({ ...ASK, question: 'zweite', chatPath });
    expect(h.calls[1].opts['sessionRef']).toBeUndefined();
    expect(JSON.stringify(h.calls[1].messages)).toContain('The plan is ready.');
  });

  it('a provider switch mid-chat ignores the stale session and full-replays', async () => {
    const h = sessionHarness();
    const first = await h.engine.ask(ASK);
    h.setConfig({ provider: 'lmstudio' }); // session field belongs to claude-code now
    await h.engine.ask({ ...ASK, question: 'zweite', chatPath: first.chatPath });
    expect(h.calls[1].opts['sessionRef']).toBeUndefined();
    expect(h.calls[1].messages).toHaveLength(4); // system, user, assistant, new question
  });

  it('req-611: every call that takes tools opts into the repository tools; one without a tool loop does not', async () => {
    const h = chatHarness();
    await h.engine.ask(ASK);
    expect(h.calls[0].opts).toMatchObject({ repoTools: true });
    h.setCapabilities({ tools: false });
    await h.engine.ask(ASK);
    expect(h.calls[1].opts).not.toHaveProperty('repoTools');
  });

  it('req-675, req-699: the answer to a reply leaves vault_comment_add out, carries the COMMENT REPLY and no review rule', async () => {
    const h = chatHarness();
    await h.engine.ask({ ...ASK, question: 'Comments sent: 1 thread', reply: 'The owner left comments on this note and sends them to you now.' });
    const call = h.calls[0];
    expect(call.opts).toMatchObject({ vaultTools: true, vaultToolsExclude: ['vault_comment_add', 'vault_drawing_change', 'vault_drawing_create'] });
    // Nothing is written into the note for it (ADR-0174): only a question of his writes.
    expect(call.opts).not.toHaveProperty('vaultToolsChanges');
    const system = call.messages[0].content ?? '';
    expect(system).not.toContain('review it the way a review pass does');
    expect(system).not.toContain('vault_comment_add');
    expect(call.messages.at(-1)?.content).toContain('COMMENT REPLY:\nThe owner left comments on this note');
    // A composer turn keeps both.
    await h.engine.ask(ASK);
    expect(h.calls[1].opts).not.toHaveProperty('vaultToolsExclude');
    expect(h.calls[1].opts).toHaveProperty('vaultToolsChanges', 'write');
    expect(h.calls[1].messages[0].content).toContain('review it the way a review pass does');
  });

  it('req-698, req-829: a review pass reads, suggests and comments, signs with its profile, and carries the hand-over', async () => {
    const h = chatHarness();
    const { chatPath, outcome } = await h.engine.ask({
      ...ASK,
      note: { path: 'a.md', body: '---\nkind: concept\n---\n# A\n' },
      question: 'Architecture review',
      review: 'Point of view: Architecture review',
      author: 'Architecture review',
    });
    const call = h.calls[0];
    expect(call.opts).toMatchObject({
      vaultTools: true,
      vaultToolsExclude: ['vault_write', 'vault_move', 'vault_delete', 'vault_comment_reply', 'vault_comment_resolve', 'vault_drawing_change', 'vault_drawing_create'],
      vaultToolsAuthor: 'Architecture review',
    });
    expect(call.opts).not.toHaveProperty('vaultToolsChanges');
    const system = call.messages[0].content ?? '';
    expect(system).toContain('You are the reviewer of one Markdown document');
    expect(system).toContain('vault_comment_add');
    expect(system).toContain('A vault_edit waits here for the owner');
    // req-829: the composer's comments-only rule does not ride a pass — its findings are suggestions.
    expect(system).not.toContain('review it the way a review pass does');
    // The profile is the pass's point of view: the architect's layer stays out (req-844).
    expect(system).not.toContain('## The architect');
    expect(call.messages.at(-1)?.content).toContain('REVIEW HAND-OVER:\nPoint of view: Architecture review');
    expect(outcome.kind).toBe('answer');
    // The chat note records the model the pass ran on: the one in Settings.
    expect(parseChatNote(h.files.get(chatPath)!).frontmatter.model).toBe('glm-4.7');
  });

  it('req-700, req-844: a note with kind: concept loads the architect; any other note, and a turn without the note, does not', async () => {
    const h = chatHarness();
    await h.engine.ask({ ...ASK, note: { path: 'a.md', body: '---\nkind: concept\n---\n# A\n' } });
    const system = h.calls[0].messages[0].content ?? '';
    expect(system).toContain('## The architect');
    expect(system).toContain('### Starting from an idea');
    expect(system).not.toContain('## Concept skills');
    await h.engine.ask({ ...ASK, note: { path: 'a.md', body: '# A\n' } });
    expect(h.calls[1].messages[0].content).not.toContain('## The architect');
    await h.engine.ask({ ...ASK, note: null });
    expect(h.calls[2].messages[0].content).not.toContain('## The architect');
  });

  it('req-699: two turns on one chat run one after the other; a turn on another chat does not wait', async () => {
    const gates: (() => void)[] = [];
    const h = chatHarness(() => new Promise((resolve) => gates.push(() => resolve({ text: 'Ok.' }))));
    const opening = h.engine.ask(ASK);
    await vi.waitFor(() => expect(gates).toHaveLength(1));
    gates[0]!();
    const first = await opening;
    const a = h.engine.ask({ ...ASK, question: 'eins', chatPath: first.chatPath });
    const b = h.engine.ask({ ...ASK, question: 'zwei', chatPath: first.chatPath });
    const other = h.engine.ask({ ...ASK, question: 'woanders' });
    // The second turn on the chat has not reached the model while the first runs; the other chat has.
    await vi.waitFor(() => expect(gates).toHaveLength(3));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(gates).toHaveLength(3);
    gates[1]!();
    gates[2]!();
    await a;
    await other;
    await vi.waitFor(() => expect(gates).toHaveLength(4));
    gates[3]!();
    await b;
    const questions = h.calls.map((call) => call.messages.at(-1)?.content ?? '');
    expect(questions[3]).toContain('zwei');
    expect(questions.slice(1, 3).some((text) => text.includes('eins'))).toBe(true);
  });

  it("req-674: a resumed session gets the owner's changes as a diff (the catch-up line is gone)", async () => {
    const edited = chatHarness(() => ({ text: 'Ok.', sessionRef: 'sess-9' }));
    edited.setCapabilities({ sessions: true });
    edited.setConfig({ provider: 'claude-code' });
    const e1 = await edited.engine.ask({ ...ASK, question: 'Lies.', note: { path: 'a.md', body: '# A\n\n## B\n\nalt\n' } });
    await edited.engine.ask({ ...ASK, question: 'weiter', chatPath: e1.chatPath, note: { path: 'a.md', body: '# A\n\n## B\n\nneu\n' } });
    const user = edited.calls[1].messages[1];
    expect(user.content).toContain('INSTRUCTION / QUESTION:');
    expect(user.content).toContain('+neu');
    expect(user.content).not.toContain('was applied by the user');
  });
});

describe('assistant plugin chat engine — failure semantics', () => {
  it('a failed generation truncates back the dangling user turn', async () => {
    const h = chatHarness(() => new Error('HTTP 500: boom'));
    await expect(h.engine.ask(ASK)).rejects.toThrow(/boom/);
    const path = [...h.files.keys()][0];
    const view = parseChatNote(h.files.get(path)!);
    expect(view.turns).toHaveLength(0);
  });

  it('a cancelled generation also leaves no dangling turn', async () => {
    const abort = new Error('The operation was aborted.');
    abort.name = 'AbortError';
    const h = chatHarness(() => abort);
    await expect(h.engine.ask(ASK)).rejects.toThrow();
    const path = [...h.files.keys()][0];
    expect(parseChatNote(h.files.get(path)!).turns).toHaveLength(0);
  });

  it('a failed resume retries once with full replay, then truncates on failure', async () => {
    let attempt = 0;
    const h = chatHarness((_call, index) => {
      if (index === 0) {
        return { text: 'eins', sessionRef: 'sess-1' };
      }
      attempt++;
      if (attempt === 1) {
        return new Error('No conversation found with session sess-1');
      }
      return { text: 'retry hat geklappt' };
    });
    h.setCapabilities({ sessions: true });
    h.setConfig({ provider: 'claude-code' });
    const first = await h.engine.ask(ASK);
    const result = await h.engine.ask({ ...ASK, question: 'zweite', chatPath: first.chatPath });
    expect(result.outcome).toEqual({ kind: 'answer', text: 'retry hat geklappt' });
    // Attempt 2 = the stale resume (sessionRef), attempt 3 = full replay.
    expect(h.calls[1].opts['sessionRef']).toBe('sess-1');
    expect(h.calls[2].opts['sessionRef']).toBeUndefined();
    expect(h.calls[2].messages).toHaveLength(4);
    const view = parseChatNote(h.files.get(first.chatPath)!);
    expect(view.turns).toHaveLength(4); // 2 exchanges, no dangling turn
  });
});

describe('assistant plugin chat engine — edit proposals', () => {
  it('an edit reply persists the proposal marker and returns the confirm outcome', async () => {
    const h = chatHarness(() => ({ text: '````document\n# Geändert\n````' }));
    const { outcome, chatPath } = await h.engine.ask({ ...ASK, question: 'Mach das anders.' });

    expect(outcome.kind).toBe('edit');
    if (outcome.kind === 'edit') {
      expect(outcome.after).toBe('# Geändert\n');
      expect(outcome.before).toBe(DOC);
      expect(outcome.summary).toBe('Mach das anders.');
    }
    const view = parseChatNote(h.files.get(chatPath)!);
    expect(view.turns[1].text).toBe('[Proposed a change to `a.md`]');

    // After the user confirms, the outcome line lands in the turn's fence:
    const store = new VaultChatNoteStore({
      read: async (p) => h.files.get(p)!,
      writeAnnounced: async (p, c) => void h.files.set(p, c),
      listMarkdownFiles: async () => [],
    });
    await store.appendEditOutcome(chatPath, { path: 'a.md', applied: true, after: '# Geändert\n' });
    const updated = parseChatNote(h.files.get(chatPath)!);
    expect(updated.turns[1].tool).toEqual([
      { kind: 'edit', path: 'a.md', applied: true, after: '# Geändert\n' },
    ]);
  });

  it('the user message sends the document first, then every file', async () => {
    const h = chatHarness();
    const many = Array.from({ length: 25 }, (_, i) => ({ path: `f${i}.md`, body: 'x' }));
    await h.engine.ask({ ...ASK, extraFiles: many });
    const user = h.calls[0].messages[1];
    expect(user.content).toContain('DOCUMENT (a.md):');
    expect(String(user.content).match(/FILE \(/g)).toHaveLength(25);
  });

  it('a drawing is only named, and a rewrite of its text is no proposal (ADR-0184)', async () => {
    const h = chatHarness(() => ({ text: 'Here it is.\n````document\n<mxfile/>\n````' }));
    const { outcome } = await h.engine.ask({ ...ASK, note: { path: 'heating.drawio', body: '<mxfile>secret-cell</mxfile>', vaultId: 'v1' } });
    expect(outcome).toEqual({ kind: 'answer', text: 'Here it is.' });
    expect(JSON.stringify(h.calls.map((call) => call.messages))).not.toContain('secret-cell');
  });

  it('note chip off uses the answer-only prompt and ignores a document fence', async () => {
    const h = chatHarness(() => ({ text: '````document\n# Anders\n````' }));
    const { outcome } = await h.engine.ask({ ...ASK, note: null, question: 'Was steht in b.md?' });
    const system = h.calls[0].messages[0];
    expect(system.content).toContain('no document is attached to change');
    // No edit target exists: the reply stays a plain answer, verbatim.
    expect(outcome).toEqual({ kind: 'answer', text: '````document\n# Anders\n````' });
  });
});

describe('assistant plugin chat engine — document-fence protocol', () => {
  it('an edit request with no usable fence degrades to a plain answer', async () => {
    const h = chatHarness(() => ({ text: 'I would rather not change the document.' }));
    const { outcome } = await h.engine.ask({ ...ASK, question: 'Mach das anders.' });
    // A prose decline streams as an answer; it is NOT a parse failure.
    expect(outcome).toEqual({ kind: 'answer', text: 'I would rather not change the document.' });
  });

  it('a document fence with inner ``` fences survives intact', async () => {
    const reply = [
      'Here is the change:',
      '````document',
      '# T',
      '```js',
      'code();',
      '```',
      '# More',
      '````',
    ].join('\n');
    const h = chatHarness(() => ({ text: reply }));
    const { outcome } = await h.engine.ask({ ...ASK, question: 'Mach das anders.' });
    expect(outcome.kind).toBe('edit');
    if (outcome.kind === 'edit') {
      expect(outcome.after).toBe('# T\n```js\ncode();\n```\n# More\n');
    }
  });

  it('a tools-ran-but-empty reply keeps the turn with what the tools did', async () => {
    const h = chatHarness(() => ({
      text: '',
      toolTrace: [
        {
          role: 'assistant',
          content: null,
          tool_calls: [
            { id: 't1', type: 'function', function: { name: 'vault_search', arguments: '{}' } },
          ],
        },
        { role: 'tool', tool_call_id: 't1', content: '3 hits' },
      ],
    }));
    // A write may already be on disk: the trace must not vanish with the
    // turn (ADR-0071). The answer says what happened instead.
    const { outcome, chatPath } = await h.engine.ask(ASK);
    expect(outcome).toMatchObject({ kind: 'answer' });
    expect(outcome.kind === 'answer' ? outcome.text : '').toMatch(/used tools but gave no answer/);
    const turns = parseChatNote(h.files.get(chatPath)!).turns;
    expect(turns).toHaveLength(2);
    expect(turns[1].tool.map((entry) => entry.kind)).toEqual(['call', 'result']);
  });

  it('a reply with nothing at all still fails and leaves no turn behind', async () => {
    const h = chatHarness(() => ({ text: '' }));
    await expect(h.engine.ask(ASK)).rejects.toThrow(/no message content/);
    const path = [...h.files.keys()][0];
    expect(parseChatNote(h.files.get(path)!).turns).toHaveLength(0);
  });

  it('asks again without tools when the endpoint refused them, and remembers it', async () => {
    let n = 0;
    const h = chatHarness(() => (n++ === 0 ? { text: 'half', toolsDropped: true } : { text: 'plain' }));
    h.config.tools.webFetch.enabled = true;

    const { outcome } = await h.engine.ask({ ...ASK, web: true });

    expect(outcome).toEqual({ kind: 'answer', text: 'plain' });
    // First call: tools attached and described. Second: neither.
    expect(h.calls[0].opts['externalTools']).toBe(true);
    expect(h.calls[0].messages[0].content).toContain('web_fetch');
    expect(h.calls[1].opts['externalTools']).toBeUndefined();
    expect(h.calls[1].messages[0].content).not.toContain('web_fetch');
    expect(h.calls[1].messages[0].content).not.toContain('How to work with tools');

    // The next ask to the same model does not pay for a refusal again.
    await h.engine.ask({ ...ASK, web: true, question: 'again' });
    expect(h.calls.filter((call) => call.opts['externalTools'] === true)).toHaveLength(1);
  });
});

describe('assistant plugin chat engine — tasks_list tool (SDK 1.11)', () => {
  const TASK: SdkTaskRecord = {
    path: 'daily/a.md',
    vaultId: 'v1',
    line: 3,
    text: 'Aufräumen',
    done: false,
    kind: 'checkbox',
    heading: null,
    tags: [],
    due: '2026-10-02',
    priority: 'high',
  };

  it('attaches the tasks tool to a normal ask when the port provides one', async () => {
    const h = chatHarness();
    h.tasksTool = {
      spec: TASKS_LIST_SPEC,
      run: async () => `${JSON.stringify(TASK)}`,
      query: async () => [],
    };

    await h.engine.ask(ASK);

    const opts = h.calls[0]?.opts as {
      tools?: ToolSpec[];
      maxToolRounds?: number;
      onToolCall?: (name: string, args: string) => Promise<string>;
      vaultTools?: boolean;
    };
    expect(opts.tools?.map((t) => t.name)).toEqual(['tasks_list', 'question', 'needs_web']);
    expect(opts.maxToolRounds).toBeUndefined(); // the user's budget, applied by the host
    expect(opts.vaultTools).toBe(true); // for the attached note only
    expect((opts as { vaultToolsScope?: string[] }).vaultToolsScope).toEqual([]);
    expect(await opts.onToolCall?.('tasks_list', '{}')).toContain('Aufräumen');
    expect(await opts.onToolCall?.('other_tool', '{}')).toMatch(/^Error: there is no tool/);
    // The system prompt tells the model to prefer the tool for task questions.
    const system = h.calls[0]?.messages[0] as { role: string; content: string };
    expect(system.content).toContain('- tasks_list');
  });

  it('no task provider means no tool and no tasks note', async () => {
    const h = chatHarness();
    await h.engine.ask(ASK);
    const opts = h.calls[0]?.opts as { tools?: unknown };
    expect((opts.tools as { name: string }[] | undefined)?.map((t) => t.name)).toEqual(['question', 'needs_web']); // req-810: the question card rides every composer turn
    const system = h.calls[0]?.messages[0] as { content: string };
    expect(system.content).not.toContain('tasks_list');
    // The wikilink note rides regardless (navigation is prompt-level, SDK 1.11).
    expect(system.content).toContain('wikilinks');
  });

  it('a tool-carrying turn persists the call/result pair in the drey-tool fence', async () => {
    const h = chatHarness(() => ({
      text: 'Du hast eine offene Aufgabe.',
      toolTrace: [
        {
          role: 'assistant',
          content: null,
          tool_calls: [
            { id: 'tk1', type: 'function', function: { name: 'tasks_list', arguments: '{}' } },
          ],
        },
        { role: 'tool', tool_call_id: 'tk1', content: `${JSON.stringify(TASK)}` },
      ],
    }));
    h.tasksTool = {
      spec: TASKS_LIST_SPEC,
      run: async () => `${JSON.stringify(TASK)}`,
      query: async () => [TASK],
    };

    const { chatPath } = await h.engine.ask(ASK);
    const view = parseChatNote(h.files.get(chatPath)!);
    expect(view.turns[1].tool).toEqual([
      { kind: 'call', id: 'tk1', name: 'tasks_list', arguments: '{}' },
      {
        kind: 'result',
        id: 'tk1',
        content: `${JSON.stringify(TASK)}`,
      },
    ]);
  });
});

describe('assistant plugin tasks tool — runner + hydration (SDK 1.11)', () => {
  const TASK: SdkTaskRecord = {
    path: 'daily/a.md',
    vaultId: 'v1',
    line: 3,
    text: 'Aufräumen',
    done: false,
    kind: 'checkbox',
    heading: null,
    tags: [],
    due: null,
    priority: null,
  };

  it('runTasksListTool emits one JSON line per record and a truncation note', async () => {
    const provider = {
      query: async () => Array.from({ length: 152 }, (_, i) => ({ ...TASK, line: i + 1 })),
      setDone: async () => TASK,
    };
    const out = await runTasksListTool(provider, '{}');
    const lines = out.split('\n');
    expect(lines).toHaveLength(151); // 150 rows + the truncation note
    expect(JSON.parse(lines[0])).toMatchObject({ text: 'Aufräumen', line: 1 });
    expect(JSON.parse(lines[150])).toEqual({ truncated: 2 });
  });

  it('runTasksListTool parses includeDone/vaultId and reports the empty index', async () => {
    const seen: Array<Record<string, unknown>> = [];
    const provider = {
      query: async (opts?: Record<string, unknown>) => {
        seen.push({ ...(opts ?? {}) });
        return opts?.['includeDone'] === true ? [TASK] : [];
      },
      setDone: async () => TASK,
    };
    expect(await runTasksListTool(provider, '{"includeDone":true,"vaultId":"v1"}')).toBe(
      JSON.stringify(TASK),
    );
    // The tool always asks for the importance view (57c) unless the model
    // overrides it.
    expect(seen[0]).toEqual({ includeDone: true, vaultId: 'v1', sort: 'importance' });
    expect(await runTasksListTool(provider, 'not json')).toContain('Could not parse');
    expect(await runTasksListTool(provider, '{}')).toBe('No tasks found.');
  });

  it('runTasksListTool passes text/tag/overdue/sort intent args to the provider (57c)', async () => {
    const seen: Array<Record<string, unknown>> = [];
    const provider = {
      query: async (opts?: Record<string, unknown>) => {
        seen.push({ ...(opts ?? {}) });
        return [TASK];
      },
      setDone: async () => TASK,
    };
    await runTasksListTool(
      provider,
      '{"text":"Frida","tag":"#nussverzeichnis","overdue":true,"sort":"priority"}',
    );
    expect(seen[0]).toEqual({
      includeDone: false,
      text: 'Frida',
      tag: 'nussverzeichnis',
      overdue: true,
      sort: 'priority',
    });
    // Blank/unknown values stay unset; the # is stripped from the tag.
    await runTasksListTool(provider, '{"text":"   ","tag":"  ","overdue":false,"sort":"nope"}');
    expect(seen[1]).toEqual({ includeDone: false, sort: 'importance' });
  });

  it('hydrateTaskRecords re-resolves rows against the live index', () => {
    const persisted: SdkTaskRecord[] = [
      TASK,
      { ...TASK, line: 20, text: 'Verschoben', due: '2026-09-01', done: true },
    ];
    const current: SdkTaskRecord[] = [
      { ...TASK }, // same line
      // the shifted twin: same text, new line/due/done state
      { ...TASK, line: 12, text: 'Verschoben', due: '2026-10-31', done: false },
    ];
    const hydrated = hydrateTaskRecords(persisted, current);
    expect(hydrated[0]).toMatchObject({ line: 3, text: 'Aufräumen' });
    expect(hydrated[1]).toMatchObject({ line: 12, due: '2026-10-31', done: false });
    // No candidate — the persisted row stands.
    const ghost = hydrateTaskRecords([{ ...TASK, path: 'gone.md' }], current);
    expect(ghost[0]?.path).toBe('gone.md');
  });
});

describe('assistant plugin tasks tool — answer matching (57b)', () => {
  /** Invented records in the form a meeting import writes; German, because the words of the answer are matched. */
  const FRIDA: SdkTaskRecord = {
    path: 'meetings/2026-09-15-nuss-notizen.md',
    vaultId: 'v1',
    line: 22,
    text: 'Frida: Notiz "Vorrat in der Eiche" anlegen (Stichworte: winter stock, Aspekt, Buchecker als Winter-Marker)',
    done: false,
    kind: 'checkbox',
    heading: 'Aufgaben',
    tags: [],
    due: '2026-09-25',
    priority: null,
  };
  const ROBERT: SdkTaskRecord = {
    path: 'meetings/2026-09-15-nuss-notizen.md',
    vaultId: 'v1',
    line: 21,
    text: 'Robert: Summarize-Test über den Tag #nussverzeichnis laufen lassen und Ergebnis im Nusskreis vorstellen',
    done: false,
    kind: 'checkbox',
    heading: 'Aufgaben',
    tags: ['nussverzeichnis'],
    due: '2026-10-02',
    priority: null,
  };

  it('a two-sentence answer matches the tasks it paraphrases', () => {
    const answer =
      'Die wichtigsten derzeit offenen Tasks sind diejenigen mit den nächsten ' +
      'Fälligkeitsdaten: Frida muss bis zum 25.09. eine Notiz zu „Vorrat in der Eiche" ' +
      'anlegen, und Robert hat am 02.10. einen Summarize-Test über das Thema ' +
      'Nussverzeichnis durchzuführen.';
    const matched = matchTasksInAnswer(answer, [FRIDA, ROBERT]);
    expect(matched.map((t) => t.text.slice(0, 6))).toEqual(['Frida:', 'Robert']);
  });

  it('a prose answer about the topic (not tasks) triggers nothing', () => {
    const answer =
      'Das Nussverzeichnis ist eine ausführliche Liste über den Winter. ' +
      'Robert hat in der Debatte die Reihenfolge der Verstecke erläutert.';
    expect(matchTasksInAnswer(answer, [ROBERT])).toEqual([]);
  });

  it('noise rows with too few significant tokens never match', () => {
    const answer = 'Der Test ist erledigt und war erfolgreich.';
    expect(matchTasksInAnswer(answer, [{ ...ROBERT, text: 'Test' }])).toEqual([]);
  });

  it('a mixed-language answer quoting the task title still matches', () => {
    // Models keep proper titles verbatim even when the surrounding prose
    // switches language — that is what the matcher anchors to. (A fully
    // translated PARAPHRASE with zero shared words stays under the
    // threshold — documented matcher limit.)
    const answer = 'Frida muss die Notiz "Vorrat in der Eiche" anlegen — create it by 25.09.';
    expect(matchTasksInAnswer(answer, [FRIDA]).map((t) => t.line)).toEqual([22]);
  });
});

describe('assistant plugin chat engine — post-hoc task block (57b)', () => {
  const FRIDA: SdkTaskRecord = {
    path: 'meetings/2026-09-15-nuss-notizen.md',
    vaultId: 'v1',
    line: 22,
    text: 'Frida: Notiz "Vorrat in der Eiche" anlegen (Stichworte: winter stock, Aspekt, Buchecker als Winter-Marker)',
    done: false,
    kind: 'checkbox',
    heading: 'Aufgaben',
    tags: [],
    due: '2026-09-25',
    priority: null,
  };
  const ROBERT: SdkTaskRecord = {
    path: 'meetings/2026-09-15-nuss-notizen.md',
    vaultId: 'v1',
    line: 21,
    text: 'Robert: Summarize-Test über den Tag #nussverzeichnis laufen lassen und Ergebnis im Nusskreis vorstellen',
    done: false,
    kind: 'checkbox',
    heading: 'Aufgaben',
    tags: ['nussverzeichnis'],
    due: '2026-10-02',
    priority: null,
  };

  function tasksHarness(
    answer: string,
    records: readonly SdkTaskRecord[],
    options: {
      /** A tasks_list call in the model's trace: its args + result content. */
      traceTasksCall?: { args: string; result?: string };
    } = {},
  ) {
    const call = options.traceTasksCall;
    const h = chatHarness(() => ({
      text: answer,
      ...(call !== undefined
        ? {
            toolTrace: [
              {
                role: 'assistant',
                content: null,
                tool_calls: [
                  { id: 'real1', type: 'function', function: { name: 'tasks_list', arguments: call.args } },
                ],
              },
              {
                role: 'tool',
                tool_call_id: 'real1',
                content: call.result ?? records.map((r) => JSON.stringify(r)).join('\n'),
              },
            ],
          }
        : {}),
    }));
    const queryOpts: Array<Record<string, unknown>> = [];
    h.tasksTool = {
      spec: TASKS_LIST_SPEC,
      run: async () => records.map((r) => JSON.stringify(r)).join('\n'),
      query: async (opts?: Record<string, unknown>) => {
        queryOpts.push({ ...(opts ?? {}) });
        return records;
      },
    };
    return { h, queryOpts };
  }

  it('a task-shaped answer gets its MATCHED subset persisted as a synthetic pair', async () => {
    const answer =
      'Die wichtigsten offenen Tasks: Frida muss die Notiz "Vorrat in der Eiche" anlegen.';
    const { h, queryOpts } = tasksHarness(answer, [FRIDA, ROBERT]);

    const { chatPath } = await h.engine.ask(ASK);
    // The post-hoc query asks for the deterministic importance view of
    // the open set (57c).
    expect(queryOpts).toEqual([{ includeDone: false, sort: 'importance' }]);
    const view = parseChatNote(h.files.get(chatPath)!);
    const tool = view.turns[1].tool;
    expect(tool).toHaveLength(2);
    expect(tool[0]).toMatchObject({ kind: 'call', name: 'tasks_list' });
    expect(tool[1]?.kind).toBe('result');
    if (tool[1]?.kind !== 'result') {
      return;
    }
    // The block is SCOPED to what the answer discusses (57c): Frida's
    // task only — not the full index the query returned.
    const lines = tool[1].content.split('\n');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toMatchObject({ line: 22 });
  });

  it('an answer covering the whole set keeps the full block', async () => {
    const answer =
      'Robert soll den Summarize-Test über den Tag #nussverzeichnis laufen lassen und das ' +
      'Ergebnis im Nusskreis vorstellen; Frida legt die Notiz "Vorrat in der Eiche" an ' +
      '(winter stock, Aspekt, Buchecker als Winter-Marker) bis zum Stichwort.';
    const { h } = tasksHarness(answer, [FRIDA, ROBERT]);
    const { chatPath } = await h.engine.ask(ASK);
    const tool = parseChatNote(h.files.get(chatPath)!).turns[1].tool;
    expect(tool[1]?.kind).toBe('result');
    if (tool[1]?.kind !== 'result') {
      return;
    }
    expect(tool[1].content.split('\n')).toHaveLength(2);
  });

  it('a non-task answer stays fence-free', async () => {
    const { h } = tasksHarness('Das Nussverzeichnis ist eine ausführliche Liste über den Winter.', [
      FRIDA,
      ROBERT,
    ]);
    const { chatPath } = await h.engine.ask(ASK);
    expect(parseChatNote(h.files.get(chatPath)!).turns[1].tool).toEqual([]);
  });

  it('no synthetic pair when the model called the tool itself', async () => {
    const answer = 'Die wichtigsten offenen Tasks: Frida muss die Notiz "Vorrat in der Eiche" anlegen.';
    const { h } = tasksHarness(answer, [FRIDA, ROBERT], {
      traceTasksCall: { args: '{"text":"Frida"}' },
    });
    const { chatPath } = await h.engine.ask(ASK);
    const tool = parseChatNote(h.files.get(chatPath)!).turns[1].tool;
    // Exactly the real trace pair (id real1), nothing synthetic appended —
    // and a RESTRICTED call's result is never touched.
    expect(tool.map((e) => ('id' in e ? e.id : null))).toEqual(['real1', 'real1']);
    expect(tool[1]?.kind).toBe('result');
    if (tool[1]?.kind === 'result') {
      expect(tool[1].content.split('\n')).toHaveLength(2);
    }
  });

  it('an UNRESTRICTED model call is trimmed to the answer-scoped subset (57c)', async () => {
    // The exact live failure: the model called {} on a "tasks of Robert"
    // question and the block listed everything. The refine deterministically
    // scopes the persisted result to what the answer discusses.
    const answer =
      'Die wichtigsten Tasks von Robert: der Summarize-Test über den Tag #nussverzeichnis ' +
      'läuft über den Tag und das Ergebnis wird im Nusskreis vorgestellt.';
    const { h } = tasksHarness(answer, [FRIDA, ROBERT], { traceTasksCall: { args: '{}' } });
    const { chatPath } = await h.engine.ask(ASK);
    const tool = parseChatNote(h.files.get(chatPath)!).turns[1].tool;
    expect(tool.map((e) => ('id' in e ? e.id : null))).toEqual(['real1', 'real1']);
    expect(tool[1]?.kind).toBe('result');
    if (tool[1]?.kind !== 'result') {
      return;
    }
    const lines = tool[1].content.split('\n');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toMatchObject({ line: 21 }); // Robert
  });

  it('an unrestricted call with a whole-set answer stays untouched', async () => {
    // Both tasks named with enough of their own words — the answer IS the
    // whole scope, so the refine must not trim.
    const answer =
      'Robert soll den Summarize-Test über den Tag #nussverzeichnis laufen lassen und das ' +
      'Ergebnis im Nusskreis vorstellen; Frida legt die Notiz "Vorrat in der Eiche" an — ' +
      'Stichworte: winter, stock, Aspekt, Buchecker als Winter-Marker.';
    const { h } = tasksHarness(answer, [FRIDA, ROBERT], { traceTasksCall: { args: '{}' } });
    const { chatPath } = await h.engine.ask(ASK);
    const tool = parseChatNote(h.files.get(chatPath)!).turns[1].tool;
    expect(tool[1]?.kind).toBe('result');
    if (tool[1]?.kind === 'result') {
      expect(tool[1].content.split('\n')).toHaveLength(2);
    }
  });

  it('an index failure never fails the ask', async () => {
    const h = chatHarness(() => ({ text: 'Tasks: Frida muss die Notiz "Vorrat in der Eiche" anlegen.' }));
    h.tasksTool = {
      spec: TASKS_LIST_SPEC,
      run: async () => '',
      query: async () => {
        throw new Error('index gone');
      },
    };
    const { outcome } = await h.engine.ask(ASK);
    expect(outcome.kind).toBe('answer');
  });
});

describe('assistant plugin — task evaluation fixes (57d)', () => {
  const ENTROPIE: SdkTaskRecord = {
    path: 'daily/2026/09/2026-09-18.md',
    vaultId: 'v1',
    line: 7,
    text: 'Entropie-Notiz fertigstellen',
    done: false,
    kind: 'checkbox',
    heading: null,
    tags: [],
    due: null,
    priority: null,
    completed: null,
  };

  function traceOf(args: string, result: string): LlmChatResult['toolTrace'] {
    return [
      {
        role: 'assistant',
        content: null,
        tool_calls: [{ id: 't1', type: 'function', function: { name: 'tasks_list', arguments: args } }],
      },
      { role: 'tool', tool_call_id: 't1', content: result },
    ];
  }

  it('a short task matches when the answer carries ALL of its words', () => {
    // The live miss: three significant words could never reach SHARED_MIN.
    const answer = 'Als Nächstes solltest du die Entropie-Notiz fertigstellen.';
    expect(matchTasksInAnswer(answer, [ENTROPIE])).toEqual([ENTROPIE]);
    // Two of three words is topic talk, not the task.
    expect(matchTasksInAnswer('Die Entropie-Notiz ist lesenswert.', [ENTROPIE])).toEqual([]);
  });

  it('runTasksListTool maps status / completedSince onto the done view', async () => {
    const seen: Array<Record<string, unknown>> = [];
    const provider = {
      query: async (opts?: Record<string, unknown>) => {
        seen.push({ ...(opts ?? {}) });
        return [ENTROPIE];
      },
      setDone: async () => ENTROPIE,
    };
    await runTasksListTool(provider, '{"status":"done"}');
    expect(seen[0]).toEqual({ includeDone: false, status: 'done', sort: 'completed' });
    // A completion-date restriction implies the done view; a bad date is dropped.
    await runTasksListTool(provider, '{"completedSince":"2026-09-26"}');
    expect(seen[1]).toEqual({
      includeDone: false,
      status: 'done',
      completedSince: '2026-09-26',
      sort: 'completed',
    });
    await runTasksListTool(provider, '{"status":"all","completedSince":"neulich","sort":"due"}');
    expect(seen[2]).toEqual({ includeDone: false, status: 'all', sort: 'due' });
  });

  it('a done-only call is a scoped view the refine never trims', () => {
    expect(taskArgsCarryScopeRestriction('{"status":"done"}')).toBe(true);
    expect(taskArgsCarryScopeRestriction('{"completedSince":"2026-09-26"}')).toBe(true);
    expect(taskArgsCarryScopeRestriction('{"status":"all"}')).toBe(false);
    expect(taskArgsCarryScopeRestriction('{"includeDone":true}')).toBe(false);
  });

  it('the system prompt carries the task rule', async () => {
    const h = chatHarness();
    h.tasksTool = { spec: TASKS_LIST_SPEC, run: async () => '', query: async () => [] };
    await h.engine.ask(ASK);
    const system = String(h.calls[0]?.messages[0]?.content);
    expect(system).toContain('is answered from this tool');
    expect(system).toContain('only when the owner asks you to modify');
  });

  it('a fence that changes nothing is an answer, not a proposal', async () => {
    const h = chatHarness(() => ({ text: `Nichts zu tun.\n\n\`\`\`\`document\n${DOC}\`\`\`\`` }));
    const { outcome, chatPath } = await h.engine.ask({ ...ASK, question: 'ja dann mach das' });
    expect(outcome).toEqual({ kind: 'answer', text: 'Nichts zu tun.' });
    expect(parseChatNote(h.files.get(chatPath)!).turns[1].text).toBe('Nichts zu tun.');
  });

  it('a bare no-op fence falls back to a fixed line', async () => {
    const h = chatHarness(() => ({ text: `\`\`\`\`document\n${DOC}\`\`\`\`` }));
    const { outcome } = await h.engine.ask(ASK);
    expect(outcome).toEqual({ kind: 'answer', text: 'No changes were needed.' });
  });

  it('a fence in a task-lookup turn is an answer — the lookup was the request', async () => {
    // The live failure: "ja dann mach das" produced a change proposal for
    // the daily note carrying the looked-up list.
    const h = chatHarness(() => ({
      text: 'Hier sind die erledigten Aufgaben.\n\n````document\n# Titel\n\n- [x] Etwas\n````',
      toolTrace: traceOf('{"status":"done"}', JSON.stringify({ ...ENTROPIE, done: true })),
    }));
    h.tasksTool = { spec: TASKS_LIST_SPEC, run: async () => '', query: async () => [] };
    const { outcome, chatPath } = await h.engine.ask({ ...ASK, question: 'ja dann mach das' });
    expect(outcome).toEqual({ kind: 'answer', text: 'Hier sind die erledigten Aufgaben.' });
    const turn = parseChatNote(h.files.get(chatPath)!).turns[1];
    expect(turn.text).toBe('Hier sind die erledigten Aufgaben.');
    // The done view stays whole: a restricted call is never refined.
    expect(turn.tool.map((e) => e.kind)).toEqual(['call', 'result']);
  });

  it('the post-hoc block falls back to completed tasks for an answer about finished work', async () => {
    const done = { ...ENTROPIE, done: true, completed: '2026-10-09' };
    const h = chatHarness(() => ({ text: 'Zuletzt hast du die Entropie-Notiz fertigstellen können.' }));
    const queries: Array<Record<string, unknown>> = [];
    h.tasksTool = {
      spec: TASKS_LIST_SPEC,
      run: async () => '',
      query: async (opts?: Record<string, unknown>) => {
        queries.push({ ...(opts ?? {}) });
        return opts?.['status'] === 'done' ? [done] : [];
      },
    };
    const { chatPath } = await h.engine.ask({ ...ASK, note: null });
    expect(queries).toEqual([
      { includeDone: false, sort: 'importance' },
      { status: 'done', sort: 'completed' },
    ]);
    const tool = parseChatNote(h.files.get(chatPath)!).turns[1].tool;
    expect(tool[1]?.kind === 'result' && JSON.parse(tool[1].content)).toMatchObject({
      completed: '2026-10-09',
    });
  });
});

describe('assistant plugin chat engine — the title after the first exchange (req-874)', () => {
  it('a brand-new chat hands the base title service its store, placeholder and first exchange', async () => {
    const h = chatHarness(() => ({ text: 'Antwort.' }));

    const { chatPath } = await h.engine.ask(ASK);

    expect(h.titleRequests).toHaveLength(1);
    const request = h.titleRequests[0]!;
    expect(request.id).toBe(chatPath);
    expect(request.store.id).toBe('chat-notes');
    expect(request.placeholder).toBe('Worum geht es?');
    expect(request.question).toBe('Worum geht es?');
    expect(request.answer).toBe('Antwort.');
    // The engine itself makes no naming call: every model call is the turn's.
    expect(h.calls.every((call) => !String(call.messages[0]?.content ?? '').startsWith('You name chat conversations'))).toBe(true);
  });

  it('a follow-up ask never asks for a title again', async () => {
    const h = chatHarness(() => ({ text: 'Antwort.' }));
    const first = await h.engine.ask(ASK);

    await h.engine.ask({ ...ASK, question: 'Und weiter?', chatPath: first.chatPath });

    expect(h.titleRequests).toHaveLength(1);
  });
});

// -- the vault tools ride every turn that reaches a vault (ADR-0071) ---------------

function systemOf(call: ChatCall): string {
  return String(call.messages[0]?.content ?? '');
}

/** The user message of the call's turn: the last message. */
function userOf(call: ChatCall): string {
  return String(call.messages[call.messages.length - 1]?.content ?? '');
}

describe('assistant plugin chat engine — vault tools follow the turn\'s vaults (ADR-0071; no Vault chip, owner 2026-12-20)', () => {
  it('an ask that reaches a vault rides the vault tools, bound to the scope; no section rides the message by itself', async () => {
    const h = chatHarness();
    await h.engine.ask({ ...ASK, vaultIds: ['v1'] });

    const call = h.calls[0];
    const system = systemOf(call);
    expect(system).not.toContain('VAULT CONTEXT');
    expect(userOf(call)).not.toContain('VAULT CONTEXT');
    expect(system).toContain('- vault_list, vault_search, vault_read');
    expect(system).toContain('Search first, then read what you found before you answer.');
    expect(system).not.toContain('Vault context in the user message');
    // The tools themselves are the host's: the engine opts in and names the scope.
    expect(call.opts).toMatchObject({ vaultTools: true, vaultToolsScope: ['v1'] });
    expect((call.opts['tools'] as { name: string }[]).map((t) => t.name)).toEqual(['question', 'needs_web']); // req-810: the one plugin tool of a composer turn
    expect(call.opts['maxToolRounds']).toBeUndefined();
  });

  it('an ask that reaches no vault and has no note has no vault tools, no scope and no word about them', async () => {
    const h = chatHarness();
    await h.engine.ask({ ...ASK, note: null });

    const call = h.calls[0];
    expect(systemOf(call)).not.toContain('vault_');
    expect((call.opts['tools'] as { name: string }[]).map((t) => t.name)).toEqual(['question', 'needs_web']); // req-810: the one plugin tool of a composer turn
    expect(call.opts['vaultTools']).toBeUndefined();
    expect(call.opts['vaultToolsScope']).toBeUndefined();
    expect(call.opts['onToolCall']).toBeTypeOf('function');
  });

  it('a provider without tool support gets no vault content at all: no tools, no sections', async () => {
    const h = chatHarness();
    h.setCapabilities({ tools: false });
    await h.engine.ask({ ...ASK, note: null, vaultIds: ['v1'] });

    const call = h.calls[0];
    expect(userOf(call)).not.toContain('VAULT CONTEXT');
    expect(systemOf(call)).not.toContain('vault_search');
    expect(call.opts['vaultTools']).toBeUndefined();
    expect(call.opts['vaultToolsScope']).toBeUndefined();
  });
});
