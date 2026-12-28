import { describe, expect, it } from 'vitest';
import { ChatEngine, type ChatEnginePorts } from './chat-engine';
import { composeLayers, OWNER_WRITING, parseLayerFile, PLAIN_WRITING } from '../../../packages/workspace/src/prompts';
import { VaultChatNoteStore, type ChatNoteVaultPorts } from '../../../shared/conversation/vault-store';
import type { AskRequest } from '../shared/ask';
import { askBlocks, askFromTurn } from '../shared/ask-turn';
import type { BuildOutcome, BuildRequest } from './build-tool';
import type { ViewProposal, ViewProposalFacts, ViewProposalVerdict } from '../../../shared/plugin-api';
import type { ChatMessage, LlmCapabilities, LlmChatResult, ToolSpec } from '../../../shared/llm';
import type { AppConfig } from '../../../shared/app-config';
import { DEFAULT_APP_CONFIG } from '../../../shared/config/defaults';

/**
 * The chat engine's scope enforcement (ADR-0069): the host
 * filter (`vaultToolsScope`) is armed from the REGISTRY-resolved targets —
 * never from the retrieval's outcome — so a disabled or failed retrieval
 * cannot silently re-arm the base tools' active-vault default. And the
 * aux tools that read ONLY the active vault (tasks, templates) are
 * withheld when the chip's scope excludes it (observed trap: a
 * `tasks_list` result answered "what is this vault about").
 */

const VAULTS = [
  { id: 'test', name: 'TestVault', active: true },
  { id: 'docs', name: 'docs', active: false },
] as const;

function makeStore(
  initial?: Record<string, string>,
  files = new Map<string, string>(Object.entries(initial ?? {})),
): VaultChatNoteStore {
  const ports: ChatNoteVaultPorts = {
    read: async (path) => {
      const content = files.get(path);
      if (content === undefined) {
        throw new Error(`missing chat note: ${path}`);
      }
      return content;
    },
    writeAnnounced: async (path, content) => {
      files.set(path, content);
    },
    listMarkdownFiles: async () => [...files.keys()],
  };
  return new VaultChatNoteStore(ports);
}

const CONFIG: AppConfig = {
  ...DEFAULT_APP_CONFIG,
  llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, provider: 'openai-compat', model: 'm1' },
  tools: {
    ...DEFAULT_APP_CONFIG.tools,
    vault: { write: 'confirm' },
    tasks: { enabled: true },
    templates: { enabled: true, write: 'confirm' },
    webFetch: { enabled: false, approval: 'ask', searchForms: false },
    webSearch: { ...DEFAULT_APP_CONFIG.tools.webSearch },
    servers: [],
  },
};

const CAPS: LlmCapabilities = {
  tools: true,
  streaming: false,
  sessions: false,
  modelListing: false,
  imageAttachments: false,
};

const ELSEWHERE_SENTENCE = 'This chat cannot reach the crew.';
const CREW_SENTENCE = 'The crew is not running; start Drey Service to do this.';

function askRequest(overrides?: Partial<AskRequest>): AskRequest {
  return {
    question: 'worum geht es in dem vault',
    note: null,
    extraFiles: [],
    images: [],
    chatPath: null,
    noteKey: null,
    vaultIds: [],
    web: false,
    ...overrides,
  };
}

interface Harness {
  engine: ChatEngine;
  store: VaultChatNoteStore;
  calls: Array<{ messages: readonly ChatMessage[]; options: Record<string, unknown> }>;
  tasksCalls: number;
  templatesCalls: number;
  reads: Array<{ path: string; vaultId: string | null }>;
  /** The chat notes as written, by path. */
  files: Map<string, string>;
}

type NoteChange = { vaultId: string; path: string; before: string; after: string };

function makeHarness(overrides?: {
  vaults?: readonly { id: string; name: string; active: boolean; exists?: boolean }[];
  chatNote?: Record<string, string>;
  /** Plays the host: what the model's tool calls do during the one call. */
  reply?: (options: { onVaultChange?: (change: NoteChange) => void; onToolCall?: (name: string, argsJson: string) => Promise<string> }) => LlmChatResult | Promise<LlmChatResult>;
  /** Plays the renderer's desk (req-684): the `build` port. */
  build?: (request: BuildRequest) => Promise<BuildOutcome>;
  /** Plays the host's check of a proposed view (req-746). */
  proposeView?: (proposal: ViewProposal) => Promise<ViewProposalVerdict>;
  config?: AppConfig;
  caps?: LlmCapabilities;
  /** Plays the host's merged tool set (`ctx.llm.toolSpecs`). */
  toolSpecs?: ChatEnginePorts['toolSpecs'];
  /** Plays `ctx.vault.openCommentCount` (req-654a). */
  openCommentCount?: ChatEnginePorts['openCommentCount'];
  /** Plays the prompt layers (req-842). */
  promptLayers?: ChatEnginePorts['promptLayers'];
}): Harness {
  const calls: Harness['calls'] = [];
  const reads: Harness['reads'] = [];
  const state = { tasksCalls: 0, templatesCalls: 0 };
  const ports: ChatEnginePorts = {
    readVaultText: async (path, vaultId) => {
      reads.push({ path, vaultId });
      return null;
    },
    listVaults: async () => overrides?.vaults ?? VAULTS,
    resolveAssetPath: () => null,
    picturesOf: async () => [],
    pagesOf: async () => [],
    onDelta: () => undefined,
    onReasoning: () => undefined,
    onToolEvent: () => undefined,
    tasksTool: () => {
      state.tasksCalls += 1;
      return {
        spec: { name: 'tasks_list', description: 'list tasks', parameters: { type: 'object', properties: {} } },
        run: async () => '',
        query: async () => [],
      };
    },
    templateTools: () => {
      state.templatesCalls += 1;
      return { specs: [], names: new Set(), run: async () => '' };
    },
    ...(overrides?.build !== undefined ? { build: overrides.build } : {}),
    ...(overrides?.proposeView !== undefined ? { proposeView: overrides.proposeView } : {}),
    ...(overrides?.toolSpecs !== undefined ? { toolSpecs: overrides.toolSpecs } : {}),
    ...(overrides?.openCommentCount !== undefined ? { openCommentCount: overrides.openCommentCount } : {}),
    ...(overrides?.promptLayers !== undefined ? { promptLayers: overrides.promptLayers } : {}),
  };
  const files = new Map<string, string>(Object.entries(overrides?.chatNote ?? {}));
  const store = makeStore(undefined, files);
  const engine = new ChatEngine(
    store,
    () => overrides?.config ?? CONFIG,
    async (messages, options) => {
      calls.push({ messages, options: (options ?? {}) as Record<string, unknown> });
      // The title call carries no options and is no part of the exchange.
      if (overrides?.reply !== undefined && options !== undefined) {
        return overrides.reply(options);
      }
      const result: LlmChatResult = { text: 'Answer.' };
      return result;
    },
    () => overrides?.caps ?? CAPS,
    ports,
  );
  return {
    engine,
    store,
    calls,
    reads,
    files,
    get tasksCalls() {
      return state.tasksCalls;
    },
    get templatesCalls() {
      return state.templatesCalls;
    },
  };
}

describe('ChatEngine scope enforcement (ADR-0069, ADR-0071)', () => {
  it('arms the host scope from the registry; a vault the registry does not list drops out', async () => {
    const h = makeHarness();
    await h.engine.ask(askRequest({ vaultIds: ['docs', 'elsewhere'] }));
    // calls[0] is the ask; the fire-and-forget title call may land as a
    // second entry — the assertion only reads the ask's options.
    expect(h.calls[0].options['vaultToolsScope']).toEqual(['docs']);
  });

  it('withholds the active-vault-only tools when the scope excludes the active vault', async () => {
    const h = makeHarness();
    await h.engine.ask(askRequest({ vaultIds: ['docs'] }));
    expect(h.tasksCalls).toBe(0);
    expect(h.templatesCalls).toBe(0);
    const system = h.calls[0].messages[0]?.content ?? '';
    expect(typeof system).toBe('string');
    // The prompt binds "the vault" to the turn's vaults.
    expect(system).toContain('The vault for this question: docs (`docs`)');
    // Tools that are not attached are not mentioned at all (ADR-0071):
    // tasks and templates went with the active vault. The vault tools
    // stay — the host bounds them to the scope.
    expect(system).not.toContain('tasks_list');
    expect(system).not.toContain('template_list');
    expect(system).toContain('- vault_list, vault_search, vault_read');
    expect(h.calls[0].options['vaultTools']).toBe(true);
    expect(h.calls[0].options['vaultToolsScope']).toEqual(['docs']);
  });

  it('keeps the aux tools when the scope includes the active vault', async () => {
    const h = makeHarness();
    await h.engine.ask(askRequest({ vaultIds: ['test', 'docs'] }));
    expect(h.calls[0].options['vaultToolsScope']).toEqual(['test', 'docs']);
    expect(h.tasksCalls).toBe(1);
    expect(h.templatesCalls).toBe(1);
    const system = h.calls[0].messages[0]?.content ?? '';
    expect(system).toContain('it defaults to the active vault (`test`)');
    expect(system).toContain('A question about tasks');
  });

  it('does not arm a scope and adds no scope notes when the turn reaches no vault', async () => {
    const h = makeHarness();
    await h.engine.ask(askRequest({ vaultIds: [] }));
    expect(h.calls[0].options['vaultToolsScope']).toBeUndefined();
    const system = h.calls[0].messages[0]?.content ?? '';
    expect(system).not.toContain('The vault for this question');
    // No vault: no way into the vault beyond what is attached (ADR-0071).
    expect(h.calls[0].options['vaultTools']).toBeUndefined();
    expect(system).not.toContain('vault_search');
  });

  it('reads an earlier attachment in the vault it was judged in — the active one for an older record — and in no other', async () => {
    const h = makeHarness({
      chatNote: {
        'chats/2026/10/chat.md': [
          '---',
          'kind: chat',
          'created: "2026-10-11T10:00:00"',
          'updated: "2026-10-11T10:00:00"',
          '---',
          '',
          '## User — 2026-10-11T10:00:00',
          '',
          'first question',
          '',
          '[[docs/manual.md]]',
          '',
          '## Assistant — 2026-10-11T10:00:05',
          '',
          'An answer.',
          '',
        ].join('\n'),
      },
    });
    const chatPath = 'chats/2026/10/chat.md';
    await h.engine.ask(
      askRequest({ vaultIds: ['docs'], chatPath }),
    );
    // ADR-0141: no fallback through the turn's other vaults — the file was judged in one vault only.
    expect(h.reads).toEqual([{ path: 'docs/manual.md', vaultId: null }]);
  });
});

describe('ChatEngine — a question about a selection (milestone 74)', () => {
  it('sends the selection as its own block and quotes it into the persisted turn', async () => {
    const h = makeHarness();
    const result = await h.engine.ask(
      askRequest({
        question: 'Was heißt das?',
        note: { path: 'a.md', body: 'Erster Satz. Zweiter Satz.' },
        selection: 'Zweiter Satz.',
      }),
    );

    const user = h.calls[0]?.messages.at(-1);
    expect(user?.role).toBe('user');
    expect(user?.content).toContain('INSTRUCTION / QUESTION:\nWas heißt das?');
    expect(user?.content).toContain('SELECTED SECTION');
    expect(user?.content).toContain('Zweiter Satz.\n\nDOCUMENT (a.md):');

    const view = await h.store.read(result.chatPath);
    expect(view.turns[0]?.text).toBe('> Zweiter Satz.\n\nWas heißt das?');
  });

  it('leaves an ordinary ask untouched', async () => {
    const h = makeHarness();
    const result = await h.engine.ask(askRequest({ question: 'Hallo?' }));
    expect(h.calls[0]?.messages.at(-1)?.content).not.toContain('SELECTED SECTION');
    const view = await h.store.read(result.chatPath);
    expect(view.turns[0]?.text).toBe('Hallo?');
  });
});

describe('ChatEngine — a long note is the whole edit target (review of 0a957d78a)', () => {
  it('a 150,000-character note rides whole from the turn, and a fence reply proposes against it with its tail', async () => {
    const tail = `\n## Tail\n${'t'.repeat(1000)}\n`;
    const body = `# Long\n\n${'a'.repeat(150_000 - 8 - tail.length)}${tail}`;
    expect(body.length).toBe(150_000);
    const changed = body.replace('# Long', '# Longer');
    const h = makeHarness({ reply: () => ({ text: `Renamed.\n\`\`\`\`document\n${changed}\`\`\`\`` }) });
    // As main admits it (the gate never cuts a note) and the Assistant reads it from the turn.
    const ask = askFromTurn({ turnId: 't', conversation: { id: null }, text: 'Rename the title', blocks: askBlocks(askRequest()), note: { path: 'long.md', vaultId: 'test', text: body } });
    expect(ask.note?.body).toBe(body);
    const result = await h.engine.ask(ask);
    expect(result.outcome.kind).toBe('edit');
    const after = (result.outcome as { after: string }).after;
    expect(after.endsWith(tail)).toBe(true);
    expect(after.length).toBe(changed.length);
  });
});

describe('ChatEngine — the attached note through the vault tools (milestone 78)', () => {
  const NOTE = { path: 'notes/plan.md', body: '# Plan\n\nFee: 10\n', vaultId: 'test' };
  const AFTER = '# Plan\n\nFee: 12\n';
  const systemOf = (h: Harness): string => h.calls[0].messages[0]?.content ?? '';

  it('puts the note into the tools\' scope when the turn reaches no vault', async () => {
    const h = makeHarness();
    await h.engine.ask(askRequest({ note: NOTE }));

    expect(h.calls[0].options).toMatchObject({
      vaultTools: true,
      vaultToolsScope: [],
      vaultToolsFiles: [{ vaultId: 'test', path: 'notes/plan.md' }],
    });
    expect(systemOf(h)).toContain('call vault_edit with the document\'s path');
    expect(systemOf(h)).not.toContain('````document');
  });

  it('keeps the chip\'s vaults as the scope and adds the note beside them', async () => {
    const h = makeHarness();
    await h.engine.ask(askRequest({ note: NOTE, vaultIds: ['docs'] }));

    expect(h.calls[0].options).toMatchObject({
      vaultToolsScope: ['docs'],
      vaultToolsFiles: [{ vaultId: 'test', path: 'notes/plan.md' }],
    });
  });

  it('a change the tools made is the turn\'s applied edit, and the reply is an answer', async () => {
    const h = makeHarness({
      reply: (options) => {
        options.onVaultChange?.({ vaultId: 'test', path: 'notes/other.md', before: 'a', after: 'b' });
        options.onVaultChange?.({ vaultId: 'test', path: NOTE.path, before: NOTE.body, after: AFTER });
        return { text: 'Raised the fee to 12.' };
      },
    });

    const result = await h.engine.ask(askRequest({ note: NOTE }));

    expect(result.outcome).toEqual({ kind: 'answer', text: 'Raised the fee to 12.' });
    const chat = h.files.get(result.chatPath) ?? '';
    expect(chat).toContain('Fee: 12');
    expect(chat).not.toContain('notes/other.md');
  });

  it('a fenced document after a tool change is not offered as a second proposal', async () => {
    const h = makeHarness({
      reply: (options) => {
        options.onVaultChange?.({ vaultId: 'test', path: NOTE.path, before: NOTE.body, after: AFTER });
        return { text: 'Done.\n\n````document\n# Something else\n````' };
      },
    });

    const result = await h.engine.ask(askRequest({ note: NOTE }));

    expect(result.outcome).toEqual({ kind: 'answer', text: 'Done.' });
  });

  it('a chat note and a file from outside the vaults keep the whole-document reply form', async () => {
    for (const note of [
      { path: 'chats/2026/10/talk.md', body: 'x\n', vaultId: 'test' },
      { path: 'C:\\Users\\me\\notes.md', body: 'x\n' },
    ]) {
      const h = makeHarness();
      await h.engine.ask(askRequest({ note }));

      expect(h.calls[0].options['vaultToolsFiles']).toBeUndefined();
      expect(h.calls[0].options['vaultTools']).toBeUndefined();
      expect(systemOf(h)).toContain('````document');
    }
  });

  // D-141: a note of a vault the host's tools do not reach — not one of the listed vaults (a tab of
  // another workspace) or one whose folder is gone. The host's scope drops such a file, so the call
  // must neither carry it nor promise vault_edit: it keeps the whole-document reply form.
  it('a note of a vault outside the listed ones, or of a missing folder, keeps the whole-document reply form (D-141)', async () => {
    for (const vaults of [
      VAULTS.filter((vault) => vault.id !== 'test'),
      VAULTS.map((vault) => (vault.id === 'test' ? { ...vault, exists: false } : vault)),
    ]) {
      const h = makeHarness({ vaults });
      await h.engine.ask(askRequest({ note: NOTE }));

      expect(h.calls[0].options['vaultToolsFiles']).toBeUndefined();
      expect(h.calls[0].options['vaultTools']).toBeUndefined();
      expect(systemOf(h)).not.toContain('vault_edit');
      expect(systemOf(h)).toContain('````document');
    }
  });

  it('names vault_edit only when the host offers it (ADR-0071, D-141)', async () => {
    const spec = (name: string): ToolSpec => ({ name, description: name, parameters: { type: 'object', properties: {} } });
    const without = makeHarness({ toolSpecs: () => [spec('vault_read'), spec('vault_comments')] });
    await without.engine.ask(askRequest({ note: NOTE }));
    expect(systemOf(without)).not.toContain('vault_edit');

    const offered = makeHarness({ toolSpecs: () => [spec('vault_read'), spec('vault_edit'), spec('vault_write')] });
    await offered.engine.ask(askRequest({ note: NOTE }));
    expect(systemOf(offered)).toContain('call vault_edit with the document\'s path');
  });

  // req-654a: the open comments ride every turn on the note, not only a Revise.
  it('the open comments ride every turn on the note — a count and a rule in the user message (req-654a)', async () => {
    const asked: { path: string; vaultId: string }[] = [];
    const h = makeHarness({
      openCommentCount: async (path, vaultId) => {
        asked.push({ path, vaultId });
        return 2;
      },
    });
    const userOf = (index: number): string => h.calls[index].messages.at(-1)?.content ?? '';

    const first = await h.engine.ask(askRequest({ note: NOTE, question: 'Go on.' }));
    await h.engine.ask(askRequest({ note: NOTE, question: 'And now?', chatPath: first.chatPath }));

    const turns = h.calls.filter((call) => call.options['vaultToolsFiles'] !== undefined);
    expect(turns).toHaveLength(2);
    for (const index of [0, h.calls.indexOf(turns[1])]) {
      expect(userOf(index)).toContain('OPEN COMMENTS:');
      expect(userOf(index)).toContain('`notes/plan.md`: 2 open comment threads are waiting on you, after the question above. Read them with vault_comments.');
    }
    expect(asked).toEqual([
      { path: NOTE.path, vaultId: 'test' },
      { path: NOTE.path, vaultId: 'test' },
    ]);
    // The block is never kept in the chat note: the next turn reads the count again.
    expect(h.files.get(first.chatPath) ?? '').not.toContain('OPEN COMMENTS');
  });

  it('no open comments, no comment tool offered, or no note: no block (req-654a, ADR-0071)', async () => {
    const spec = (name: string): ToolSpec => ({ name, description: name, parameters: { type: 'object', properties: {} } });
    const none = makeHarness({ openCommentCount: async () => 0 });
    await none.engine.ask(askRequest({ note: NOTE }));
    expect(none.calls[0].messages.at(-1)?.content).not.toContain('OPEN COMMENTS');

    const withoutTool = makeHarness({ openCommentCount: async () => 1, toolSpecs: () => [spec('vault_read'), spec('vault_edit')] });
    await withoutTool.engine.ask(askRequest({ note: NOTE }));
    expect(withoutTool.calls[0].messages.at(-1)?.content).not.toContain('vault_comments');

    const offered = makeHarness({ openCommentCount: async () => 1, toolSpecs: () => [spec('vault_edit'), spec('vault_comments')] });
    await offered.engine.ask(askRequest({ note: NOTE }));
    expect(offered.calls[0].messages.at(-1)?.content).toContain('1 open comment thread is waiting on you');

    const counted: string[] = [];
    const chatNote = makeHarness({ openCommentCount: async (path) => (counted.push(path), 1) });
    await chatNote.engine.ask(askRequest({ note: { path: 'chats/2026/10/talk.md', body: 'x\n', vaultId: 'test' } }));
    await chatNote.engine.ask(askRequest({ note: { path: 'Untitled-1', body: 'x\n' } }));
    expect(counted).toEqual([]);
  });

  it('a tab that was never saved is edited with the tools', async () => {
    const h = makeHarness({
      reply: (options) => {
        options.onVaultChange?.({ vaultId: '', path: 'Untitled-1', before: 'x\n', after: 'y\n' });
        return { text: 'Shortened.' };
      },
    });

    const result = await h.engine.ask(
      askRequest({ note: { path: 'Untitled-1', body: 'x\n' } }),
    );

    expect(h.calls[0].options).toMatchObject({
      vaultTools: true,
      vaultToolsScope: [],
      vaultToolsFiles: [{ vaultId: null, path: 'Untitled-1' }],
    });
    expect(result.outcome).toMatchObject({ kind: 'answer', text: 'Shortened.' });
  });

  it('a provider without a tool loop keeps the whole-document reply form', async () => {
    const h = makeHarness({ caps: { ...CAPS, tools: false } });
    await h.engine.ask(askRequest({ note: NOTE }));

    expect(h.calls[0].options['vaultToolsFiles']).toBeUndefined();
    expect(systemOf(h)).toContain('````document');
    expect(systemOf(h)).not.toContain('vault_edit');
  });

});

describe('ChatEngine with no crew conversation (req-551)', () => {
  type ToolOptions = { tools?: readonly { name: string }[]; onToolCall?: (name: string, argsJson: string) => Promise<string> };

  it('attaches crew_request, names it in the prompt, and its answer is the one-sentence service message', async () => {
    const h = makeHarness();
    await h.engine.ask(askRequest({ question: 'Make a ticket for the CSV export', crew: 'absent', crewAnswer: CREW_SENTENCE }));
    const options = h.calls[0].options as ToolOptions;
    expect(options.tools?.map((tool) => tool.name)).toContain('crew_request');
    expect(await options.onToolCall?.('crew_request', '{"request":"a ticket for the CSV export"}')).toBe(CREW_SENTENCE);
    expect(String(h.calls[0].messages[0]?.content)).toContain('- crew_request: tickets, runs and errands belong to the crew.');
  });

  it('a notes question still runs with the other tools; with a crew conversation the tool is never attached nor named', async () => {
    const h = makeHarness();
    await h.engine.ask(askRequest({ question: 'What is in my daily note?' }));
    const options = h.calls[0].options as ToolOptions;
    expect(options.tools?.map((tool) => tool.name) ?? []).not.toContain('crew_request');
    expect(String(h.calls[0].messages[0]?.content)).not.toContain('crew_request');
    expect(h.tasksCalls).toBe(1);
  });

  it("with the crew running behind its own conversation, a ticket request in the model's chat gets the sentence that says where (D-155)", async () => {
    const h = makeHarness();
    await h.engine.ask(askRequest({ question: 'Lege drei Tickets an und starte sie', crew: 'elsewhere', crewAnswer: ELSEWHERE_SENTENCE }));
    const options = h.calls[0].options as ToolOptions;
    expect(options.tools?.map((tool) => tool.name)).toContain('crew_request');
    expect(await options.onToolCall?.('crew_request', '{"request":"three tickets"}')).toBe(ELSEWHERE_SENTENCE);
    expect(String(h.calls[0].messages[0]?.content)).toContain('the crew does the work');
  });

  it('req-842: the call carries the owner rule composed over his layers in place of the default', async () => {
    const plain = makeHarness();
    await plain.engine.ask(askRequest({ question: 'Hello' }));
    expect(String(plain.calls[0].messages[0]?.content)).toContain(OWNER_WRITING.text);
    const composed = composeLayers(OWNER_WRITING, [{ layer: 'personal', path: 'P/owner-writing.md', file: parseLayerFile('Mine: always a table.') }]);
    const layered = makeHarness({ promptLayers: async () => [composed] });
    await layered.engine.ask(askRequest({ question: 'Hello' }));
    expect(String(layered.calls[0].messages[0]?.content)).toContain(`${OWNER_WRITING.text}\n\nMine: always a table.`);
  });

  it('leaves the shipped text in an attached note, in his words and in an earlier turn alone, and layers a review hand-over', async () => {
    const composed = composeLayers(OWNER_WRITING, [{ layer: 'personal', path: 'P/owner-writing.md', file: parseLayerFile('---\nmode: replace\ndrey-prompt-version: 3\n---\nMy rule.') }]);
    const h = makeHarness({ promptLayers: async () => [composed] });
    const note = { path: 'Prompts.md', vaultId: 'v1', body: `# Rules\n\n${OWNER_WRITING.text}` };
    const first = await h.engine.ask(askRequest({ question: `Is this good? ${OWNER_WRITING.text}`, note, review: `Rule: ${OWNER_WRITING.text}` }));
    const sent = String(h.calls[0].messages.at(-1)?.content);
    expect(sent).toContain(note.body);
    expect(sent).toContain(`Is this good? ${OWNER_WRITING.text}`);
    expect(sent).toContain('Rule: My rule.');
    await h.engine.ask(askRequest({ question: 'And now?', note, chatPath: first.chatPath }));
    const later = h.calls.filter((call) => call.messages.some((message) => String(message.content).includes('And now?')))[0]!.messages;
    expect(String(later.find((message) => message.role === 'user')?.content)).toContain(`Is this good? ${OWNER_WRITING.text}`);
    expect(String(later[0]?.content)).not.toContain(OWNER_WRITING.text);
  });

  it('req-973: a replaced owner rule keeps plain writing on a note turn, a replaced plain writing changes only that part', async () => {
    const owner = composeLayers(OWNER_WRITING, [{ layer: 'personal', path: 'P/owner-writing.md', file: parseLayerFile('---\nmode: replace\ndrey-prompt-version: 2\n---\nMy rule.') }]);
    const replacedOwner = makeHarness({ promptLayers: async () => [owner] });
    await replacedOwner.engine.ask(askRequest({ question: 'Hello' }));
    const ownerPrompt = String(replacedOwner.calls[0].messages[0]?.content);
    expect(ownerPrompt).not.toContain(OWNER_WRITING.text);
    expect(ownerPrompt).toContain(`My rule. ${PLAIN_WRITING.text}`);
    const plain = composeLayers(PLAIN_WRITING, [{ layer: 'personal', path: 'P/plain-writing.md', file: parseLayerFile('---\nmode: replace\ndrey-prompt-version: 1\n---\nDashes are fine.') }]);
    const replacedPlain = makeHarness({ promptLayers: async () => [plain] });
    await replacedPlain.engine.ask(askRequest({ question: 'Hello' }));
    const plainPrompt = String(replacedPlain.calls[0].messages[0]?.content);
    expect(plainPrompt).toContain(`${OWNER_WRITING.text} Dashes are fine.`);
    expect(plainPrompt).not.toContain(PLAIN_WRITING.text);
  });

  it('req-684: with the crew elsewhere and a build port the call offers build beside crew_request and names it in the prompt', async () => {
    const h = makeHarness({ build: async () => ({ ok: true, ticket: 'T-1', started: true }) });
    await h.engine.ask(askRequest({ question: 'build it', crew: 'elsewhere', crewAnswer: ELSEWHERE_SENTENCE }));
    const options = h.calls[0].options as ToolOptions;
    expect(options.tools?.map((tool) => tool.name)).toEqual(expect.arrayContaining(['build', 'crew_request']));
    const crewSpec = options.tools?.find((tool) => tool.name === 'crew_request') as { description?: string } | undefined;
    expect(crewSpec?.description).not.toContain('build a concept');
    expect(String(h.calls[0].messages[0]?.content)).toContain('- build: when the owner asks to build or implement');
  });

  it('req-684: a build call with no arguments builds the attached note; the outcome is the tool result and meta.build is persisted', async () => {
    const seen: BuildRequest[] = [];
    let answer = '';
    const h = makeHarness({
      build: async (request) => {
        seen.push(request);
        return { ok: true, ticket: 'T-0012', started: true };
      },
      reply: async (options) => {
        answer = (await options.onToolCall?.('build', '{}')) ?? '';
        return { text: 'Started.' };
      },
    });
    const note = { path: 'concepts/nuts.md', body: '# Nuts\n', vaultId: 'test' };
    await h.engine.ask(askRequest({ question: 'build it', note, crew: 'elsewhere', crewAnswer: ELSEWHERE_SENTENCE }));
    expect(seen).toEqual([{ kind: 'note', vaultId: 'test', path: 'concepts/nuts.md' }]);
    expect(answer).toContain('T-0012');
    const persisted = [...h.files.values()].join('\n');
    expect(persisted).toContain('"build":{"ticket":"T-0012","note":"nuts.md"}');
  });

  it('req-684: a plain order builds without a note and the persisted meta carries the ticket only', async () => {
    const seen: BuildRequest[] = [];
    const h = makeHarness({
      build: async (request) => {
        seen.push(request);
        return { ok: true, ticket: 'T-7', started: false };
      },
      reply: async (options) => {
        await options.onToolCall?.('build', '{"order":"add a CSV export"}');
        return { text: 'Created.' };
      },
    });
    await h.engine.ask(askRequest({ question: 'build a CSV export', crew: 'elsewhere', crewAnswer: ELSEWHERE_SENTENCE }));
    expect(seen).toEqual([{ kind: 'order', text: 'add a CSV export' }]);
    expect([...h.files.values()].join('\n')).toContain('"build":{"ticket":"T-7"}');
  });

  it('req-684: a refused build answers its sentence as an error and persists no meta.build; bad arguments never reach the desk', async () => {
    let reached = 0;
    let refusal = '';
    let bad = '';
    const h = makeHarness({
      build: async () => {
        reached += 1;
        return { ok: false, sentence: 'This note is in a reference folder.' };
      },
      reply: async (options) => {
        refusal = (await options.onToolCall?.('build', '{}')) ?? '';
        bad = (await options.onToolCall?.('build', '{"note":"../x.md"}')) ?? '';
        return { text: 'Not started.' };
      },
    });
    const note = { path: 'ideas/nuts.md', body: '# Nuts\n', vaultId: 'test' };
    await h.engine.ask(askRequest({ question: 'build it', note, crew: 'elsewhere', crewAnswer: ELSEWHERE_SENTENCE }));
    expect(refusal).toBe('Error: This note is in a reference folder. Nothing was started.');
    expect(bad.startsWith('Error:')).toBe(true);
    expect(reached).toBe(1);
    expect([...h.files.values()].join('\n')).not.toContain('"build"');
  });

  it('req-684: with the crew absent, or no build port, no build tool is offered; crew_request answers its sentence', async () => {
    const note = { path: 'concepts/nuts.md', body: '# Nuts\n', vaultId: 'test' };
    const absent = makeHarness({ build: async () => ({ ok: true, ticket: 'T-1', started: true }) });
    await absent.engine.ask(askRequest({ question: 'build it', note, crew: 'absent', crewAnswer: CREW_SENTENCE }));
    const options = absent.calls[0].options as ToolOptions;
    expect(options.tools?.map((tool) => tool.name)).not.toContain('build');
    expect(await options.onToolCall?.('crew_request', '{}')).toBe(CREW_SENTENCE);
    expect(String(absent.calls[0].messages[0]?.content)).not.toContain('- build:');
    const noPort = makeHarness();
    await noPort.engine.ask(askRequest({ question: 'build it', note, crew: 'elsewhere', crewAnswer: ELSEWHERE_SENTENCE }));
    const two = noPort.calls[0].options as ToolOptions;
    expect(two.tools?.map((tool) => tool.name)).not.toContain('build');
    expect(await two.onToolCall?.('crew_request', '{}')).toBe(ELSEWHERE_SENTENCE);
  });

  it('a provider without a tool loop gets neither the tool nor its line', async () => {
    const h = makeHarness({ caps: { ...CAPS, tools: false } });
    await h.engine.ask(askRequest({ crew: 'absent', crewAnswer: CREW_SENTENCE }));
    expect(String(h.calls[0].messages[0]?.content)).not.toContain('crew_request');
  });
});

describe('ChatEngine -- propose_view (req-746)', () => {
  const FACTS: ViewProposalFacts = {
    panels: [
      { id: 'files', title: 'Files' },
      { id: 'assistant', title: 'Assistant' },
    ],
    kinds: ['diff'],
    side: { min: 180, max: 1000 },
    bottom: { min: 100, max: 500, panelMin: 260 },
    columns: 3,
  };
  const ACCEPTED: ViewProposalVerdict = {
    ok: true,
    label: 'Review week',
    layout: { left: { size: 320, panels: ['files'] } },
    plan: { left: { size: 320, panels: ['Files'] }, columns: [] },
  };
  type Tools = { tools?: ToolSpec[]; onToolCall?: (name: string, argsJson: string) => Promise<string> };

  it('the tool list stays the same from turn to turn, also when a new file joins the conversation: it stands before the cached chat', async () => {
    const h = makeHarness({ proposeView: async () => ACCEPTED });
    const first = await h.engine.ask(askRequest({ question: 'give me a view', views: FACTS }));
    await h.engine.ask(askRequest({ question: 'and with this one', views: FACTS, chatPath: first.chatPath, note: { path: 'Garden/plan.md', body: 'Beds.' } }));
    const [one, two] = h.calls.map((call) => JSON.stringify((call.options as Tools).tools));
    expect(one).toContain('propose_view');
    expect(two).toBe(one);
  });

  it('rides a composer turn that carries the facts, its lists filled from them, and the prompt names it', async () => {
    const h = makeHarness({ proposeView: async () => ACCEPTED });
    await h.engine.ask(askRequest({ question: 'give me a view', views: FACTS }));
    const spec = (h.calls[0].options as Tools).tools?.find((tool) => tool.name === 'propose_view');
    expect(spec?.description).toContain('files (Files), assistant (Assistant)');
    expect(spec?.description).toContain('180 to 1000 px');
    expect(spec?.description).toContain('at most 3 columns');
    expect(spec?.description).toContain('Document kinds: diff.');
    expect(JSON.stringify(spec?.parameters)).toContain('"enum":["files","assistant"]');
    expect(String(h.calls[0].messages[0]?.content)).toContain('- propose_view: when the owner asks for a view');
  });

  it('is not attached without the facts, without the port, or on a reply in a thread', async () => {
    const none = makeHarness({ proposeView: async () => ACCEPTED });
    await none.engine.ask(askRequest({ question: 'give me a view' }));
    const noPort = makeHarness();
    await noPort.engine.ask(askRequest({ question: 'give me a view', views: FACTS }));
    for (const h of [none, noPort]) {
      expect((h.calls[0].options as Tools).tools?.map((tool) => tool.name) ?? []).not.toContain('propose_view');
      expect(String(h.calls[0].messages[0]?.content)).not.toContain('propose_view');
    }
  });

  it('an accepted proposal answers with the clamped plan and the turn keeps it for the card', async () => {
    const asked: ViewProposal[] = [];
    let answer = '';
    const h = makeHarness({
      proposeView: async (proposal) => {
        asked.push(proposal);
        return ACCEPTED;
      },
      reply: async (options) => {
        answer = (await options.onToolCall?.('propose_view', JSON.stringify({ label: 'Review week', layout: { left: { size: 90, panels: ['files'] } }, sentence: 'Files left.' }))) ?? '';
        return { text: 'Here is one.' };
      },
    });
    await h.engine.ask(askRequest({ question: 'give me a view', views: FACTS }));
    expect(asked).toEqual([{ label: 'Review week', layout: { left: { size: 90, panels: ['files'] } } }]);
    expect(answer).toBe('The card shows the view "Review week": left 320 px (Files). The owner keeps it as a view or discards it there; tell him in one sentence what you proposed, without repeating the plan.');
    const persisted = [...h.files.values()].join('\n');
    expect(persisted).toContain('"view":{"label":"Review week","layout":{"left":{"size":320,"panels":["files"]}},"plan":{"left":{"size":320,"panels":["Files"]},"columns":[]},"sentence":"Files left."}');
  });

  it('a refusal goes back as an error and leaves no card', async () => {
    let answer = '';
    const h = makeHarness({
      proposeView: async () => ({ ok: false, sentence: 'There is no panel "gallery".' }),
      reply: async (options) => {
        answer = (await options.onToolCall?.('propose_view', '{"label":"X","layout":{"left":{"size":320,"panels":["gallery"]}}}')) ?? '';
        return { text: 'No.' };
      },
    });
    await h.engine.ask(askRequest({ question: 'give me a view', views: FACTS }));
    expect(answer).toBe('Error: There is no panel "gallery". No card was shown.');
    expect([...h.files.values()].join('\n')).not.toContain('"view":');
  });

  it('refuses a file she has not seen before the host is asked; the attached note and earlier reads count', async () => {
    const asked: ViewProposal[] = [];
    const answers: string[] = [];
    const layout = (file: string): string => JSON.stringify({ label: 'R', layout: { documents: [{ tabs: [{ file }] }] } });
    const h = makeHarness({
      proposeView: async (proposal) => {
        asked.push(proposal);
        return ACCEPTED;
      },
      reply: async (options) => {
        answers.push((await options.onToolCall?.('propose_view', layout('secret/plan.md'))) ?? '');
        answers.push((await options.onToolCall?.('propose_view', layout('Garden/plan.md'))) ?? '');
        return { text: 'ok' };
      },
    });
    const note = { path: 'Garden/plan.md', body: '# Plan\n', vaultId: 'test' };
    await h.engine.ask(askRequest({ question: 'give me a view', note, views: FACTS }));
    expect(answers[0]).toBe('Error: "secret/plan.md" is not a file you read or found in this conversation; read it first, or leave it out. No card was shown.');
    expect(answers[1]).toContain('The card shows');
    expect(asked).toHaveLength(1);
  });
});

describe('ChatEngine -- question (req-810)', () => {
  type Tools = { tools?: ToolSpec[]; onToolCall?: (name: string, argsJson: string) => Promise<string> };
  const ASK = { question: 'Platform — macOS, Linux, or both?', options: ['macOS', 'Linux', 'Both'], recommended: 2 };
  const OTHER = { question: 'Who is the keeper?', options: ['The family as a whole', 'Individual squirrels'] };
  const toolNames = (h: Harness, call = 0): string[] => ((h.calls[call]?.options as Tools).tools ?? []).map((tool) => tool.name);
  const promptOf = (h: Harness, call = 0): string => String(h.calls[call]?.messages[0]?.content);
  /** The calls of the exchange, without the title calls: the ones that carry tools — the question card rides every one. */
  const mainCalls = (h: Harness): Harness['calls'] => h.calls.filter((call) => (call.options as Tools).tools !== undefined);
  const messageOf = (h: Harness, call = 0): string => String(mainCalls(h)[call]?.messages.at(-1)?.content);
  const noteOf = (h: Harness): string => [...h.files.values()].join('\n');

  it('rides every composer turn that takes tools, in a chat with a note and in one without, and the prompt names it', async () => {
    const bare = makeHarness();
    await bare.engine.ask(askRequest());
    const onNote = makeHarness();
    await onNote.engine.ask(askRequest({ question: 'Work this out with me.', note: { path: 'concepts/chestnut.md', body: '# Chestnut', vaultId: 'v1' } }));
    for (const h of [bare, onNote]) {
      expect(toolNames(h)).toContain('question');
      expect(promptOf(h)).toContain('- question: to ask the owner something whose answers you can name, call it once per question');
      expect(promptOf(h)).toContain('Ask every open question of this kind in one answer, then end the turn.');
    }
  });

  it('does not ride a reply in a comment thread, a review pass, or a model that takes no tools', async () => {
    const reply = makeHarness();
    await reply.engine.ask(askRequest({ reply: 'In the thread.' }));
    const review = makeHarness();
    await review.engine.ask(askRequest({ review: 'A pass.' }));
    const noTools = makeHarness({ caps: { ...CAPS, tools: false } });
    await noTools.engine.ask(askRequest());
    for (const h of [reply, review, noTools]) {
      expect(toolNames(h)).not.toContain('question');
      expect(promptOf(h)).not.toContain('- question: to ask the owner');
    }
  });

  it('req-883: an ask that takes tools names every registered tool group; a reply, a review and a model without tools none', async () => {
    const groupsOf = (h: Harness): unknown => (mainCalls(h)[0]?.options as { toolGroups?: unknown } | undefined)?.toolGroups;
    const ask = makeHarness();
    await ask.engine.ask(askRequest());
    expect(groupsOf(ask)).toBe('all');
    const reply = makeHarness();
    await reply.engine.ask(askRequest({ reply: 'In the thread.' }));
    const review = makeHarness();
    await review.engine.ask(askRequest({ review: 'A pass.' }));
    for (const h of [reply, review]) {
      expect(h.calls.every((call) => (call.options as { toolGroups?: unknown }).toolGroups === undefined)).toBe(true);
    }
    const noTools = makeHarness({ caps: { ...CAPS, tools: false } });
    await noTools.engine.ask(askRequest());
    expect(noTools.calls.every((call) => (call.options as { toolGroups?: unknown }).toolGroups === undefined)).toBe(true);
  });

  it('a call asks on a card: it returns at once with what happens next, the turn keeps the questions, and the note holds them', async () => {
    const answers: string[] = [];
    const h = makeHarness({
      reply: async (options) => {
        answers.push((await options.onToolCall?.('question', JSON.stringify(ASK))) ?? '');
        answers.push((await options.onToolCall?.('question', JSON.stringify(OTHER))) ?? '');
        return { text: 'Two things are open.' };
      },
    });
    await h.engine.ask(askRequest());
    expect(answers[0]).toBe(
      'The question is on a card under your answer; the owner answers there and the answers come with the next message. Ask your other open questions the same way, one call each, then end the turn.',
    );
    expect(answers[1]).toContain('one call each, then end the turn.');
    expect(noteOf(h)).toContain(
      '"questions":[{"q":"Platform — macOS, Linux, or both?","options":["macOS","Linux","Both"],"recommended":2},{"q":"Who is the keeper?","options":["The family as a whole","Individual squirrels"]}]',
    );
  });

  it('a refused call goes back as an Error and leaves no card; the fifth card is the last of an answer', async () => {
    const answers: string[] = [];
    const h = makeHarness({
      reply: async (options) => {
        answers.push((await options.onToolCall?.('question', '{"question":"Which?","options":["only one"]}')) ?? '');
        for (let i = 1; i <= 6; i += 1) {
          answers.push((await options.onToolCall?.('question', JSON.stringify({ question: `Question ${i}?`, options: ['a', 'b'] }))) ?? '');
        }
        return { text: 'Open.' };
      },
    });
    await h.engine.ask(askRequest());
    expect(answers[0]).toBe('Error: a card takes 2 to 5 answers to pick, and this call names 1. No card was shown.');
    expect(answers[5]).toContain('That is the last card of this answer (5). ');
    expect(answers[6]).toBe('Error: this answer already holds 5 cards; ask the rest when the user has answered. No card was shown.');
    expect(noteOf(h).match(/"q":"Question \d\?"/g)).toHaveLength(5);
  });

  /** A first turn that asks the two questions on cards. */
  const asking = (): NonNullable<Parameters<typeof makeHarness>[0]>['reply'] => {
    let first = true;
    return async (options) => {
      if (first) {
        first = false;
        await options.onToolCall?.('question', JSON.stringify(ASK));
        await options.onToolCall?.('question', JSON.stringify(OTHER));
      }
      return { text: 'Two things are open.' };
    };
  };

  it('his answers ride his turn, and the call is told which of her questions he answered and which he did not', async () => {
    const h = makeHarness({ reply: asking() });
    const first = await h.engine.ask(askRequest());
    await h.engine.ask(askRequest({ question: '> Platform — macOS, Linux, or both?\nmacOS', chatPath: first.chatPath, answers: [{ q: ASK.question, ticks: [0] }] }));
    expect(messageOf(h, 1)).toContain('QUESTIONS YOU ASKED LAST TIME');
    expect(messageOf(h, 1)).toContain('Answered: Platform — macOS, Linux, or both?\nNot answered: Who is the keeper?');
    expect(noteOf(h)).toContain('"answers":[{"q":"Platform — macOS, Linux, or both?","ticks":[0]}]');
    // The block rides the call only: nothing of it is persisted with his turn.
    expect(noteOf(h)).not.toContain('QUESTIONS YOU ASKED LAST TIME');
  });

  it('what was said unasked since leaves her questions the last ones', async () => {
    const h = makeHarness({ reply: asking() });
    const { chatPath } = await h.engine.ask(askRequest());
    h.files.set(chatPath, `${h.files.get(chatPath)}\n## Assistant\n<!-- drey: {"news":[{"ability":"demo","id":"1","why":"waits"}]} -->\n\nThe plan is ready.\n`);
    await h.engine.ask(askRequest({ question: 'macOS', chatPath, answers: [{ q: ASK.question, ticks: [0] }] }));
    expect(messageOf(h, 1)).toContain('Answered: Platform');
  });

  it('a message typed freely closes the cards: his turn carries no answers, and she is told none were answered', async () => {
    const h = makeHarness({ reply: asking() });
    const first = await h.engine.ask(askRequest());
    await h.engine.ask(askRequest({ question: 'Let us settle the platform first.', chatPath: first.chatPath }));
    expect(messageOf(h, 1)).toContain('Answered: none\nNot answered: Platform — macOS, Linux, or both? / Who is the keeper?');
    expect(noteOf(h)).not.toContain('"answers"');
  });
});
