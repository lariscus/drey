import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatEngine, type ChatEnginePorts } from './chat-engine';
import { parseChatNote } from '../../../shared/conversation';
import { VaultChatNoteStore } from '../../../shared/conversation/vault-store';
import { DEFAULT_APP_CONFIG, normalizeAppConfig, type AppConfig } from '../../../shared/app-config';
import type { ChatMessage, LlmCapabilities, LlmChatResult, ToolSpec, TurnManifest } from '../../../shared/llm';
import type { CompanionLayer, CompanionLayersProvider, EarlierLesson } from '../../../shared/plugin-api';
import { SEED_IDENTITY } from '../../../packages/companion/src';
import { conceptArchitect } from '../shared/concept-architect';
import { REVIEW_SYSTEM } from './ask-prompts';

/**
 * req-581: a note turn is Pia's — her layers from the SDK's companion seam come first in the system
 * message the one context assembler builds, the turn's manifest lists them with their tokens, and
 * with no provider the turn runs on the seed identity: Drey's own assistant.
 */

interface Call {
  readonly messages: ChatMessage[];
  readonly opts: Record<string, unknown>;
}

const JOURNAL: ToolSpec = { name: 'journal_read', description: 'Reads a day of your journal.', parameters: { type: 'object', properties: { day: { type: 'string' } } } };

const LAYERS: CompanionLayer[] = [
  { id: 'identity', group: 'identity', text: '## Who Pia is\n\nPia is Mission Control.' },
  { id: 'owner', group: 'standing', text: '## The owner\n\nRobert is the owner.' },
  { id: 'focus', group: 'standing', text: '## Focus\n\nExport by Friday.' },
  { id: 'memory', group: 'standing', text: '## Memory\n\n- The owner prefers short answers.' },
  { id: 'journal', group: 'standing', text: 'Your journal: yesterday, 3 entries (journal_read).', tool: 'journal_read' },
];

function provider(over: Partial<CompanionLayersProvider> = {}): CompanionLayersProvider & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    layers: async () => LAYERS,
    propose: async () => ({ ok: true }),
    tools: [JOURNAL],
    call: async (name) => {
      calls.push(name);
      return 'There is no daily note for 2026-11-24.';
    },
    readOnlyPaths: () => ['tickets/_meta/personas/pia/memory.md'],
    ...over,
  };
}

function harness(options: { assistantName?: () => string; companion?: CompanionLayersProvider | null; reply?: (call: Call, index: number) => LlmChatResult | Promise<LlmChatResult>; tools?: boolean; sessions?: boolean } = {}) {
  const files = new Map<string, string>();
  const calls: Call[] = [];
  const manifests: TurnManifest[] = [];
  const store = new VaultChatNoteStore({
    read: async (path) => {
      const text = files.get(path);
      if (text === undefined) {
        throw new Error(`missing ${path}`);
      }
      return text;
    },
    writeAnnounced: async (path, text) => {
      files.set(path, text);
      return 0;
    },
    listMarkdownFiles: async () => [...files.keys()],
  });
  const config: AppConfig = {
    ...normalizeAppConfig({ ...DEFAULT_APP_CONFIG, llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, model: 'glm-5.3' } }),
    tools: { ...structuredClone(DEFAULT_APP_CONFIG.tools), vault: { write: 'confirm' } },
  };
  const capabilities: LlmCapabilities = { tools: options.tools !== false, streaming: true, sessions: options.sessions === true, modelListing: true, imageAttachments: false };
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
    companion: () => (options.companion === undefined ? null : options.companion),
    toolSpecs: (opts) => [...((opts as { tools?: readonly ToolSpec[] } | undefined)?.tools ?? [])],
    manifests: { append: async (_vault, _chat, manifest) => void manifests.push(manifest) },
    activeVaultId: async () => 'v1',
    ...(options.assistantName === undefined ? {} : { assistantName: options.assistantName }),
  };
  const engine = new ChatEngine(
    store,
    () => config,
    async (messages, opts) => {
      const call: Call = { messages: [...messages], opts: (opts ?? {}) as Record<string, unknown> };
      const index = calls.length;
      calls.push(call);
      return (await options.reply?.(call, index)) ?? { text: 'Antwort.', usage: { inputTokens: 900, outputTokens: 40 } };
    },
    () => capabilities,
    ports,
  );
  return { engine, calls, manifests, files };
}

const ASK = {
  question: 'Worum geht es?',
  note: null,
  extraFiles: [] as { path: string; body: string }[],
  images: [] as string[],
  chatPath: null as string | null,
  noteKey: null as string | null,
  vaultIds: [] as string[],
  web: false,
};

// The prompt names the time: two turns that are compared are asked in the same minute.
beforeEach(() => void vi.useFakeTimers({ now: new Date(2026, 10, 24, 10, 0), toFake: ['Date'] }));
afterEach(() => void vi.useRealTimers());

describe('a note turn on Pia’s layers (req-581)', () => {
  it('puts her layers first in the system message, and the manifest lists identity, owner, focus and memory with tokens', async () => {
    const h = harness({ companion: provider() });
    await h.engine.ask(ASK);

    const system = h.calls[0]!.messages[0]!.content ?? '';
    expect(system.startsWith('## Who Pia is')).toBe(true);
    // Her layers stand before the Assistant's own parts (the role, the environment, the rules).
    expect(h.manifests[0]!.assembly.layers.map((layer) => layer.id).slice(0, 5)).toEqual(['identity', 'owner', 'focus', 'memory', 'journal']);
    const manifest = h.manifests[0]!;
    const figures = new Map(manifest.assembly.layers.map((layer) => [layer.id, layer]));
    for (const id of ['identity', 'owner', 'focus', 'memory']) {
      expect(figures.get(id)?.tokens).toBeGreaterThan(0);
      expect(figures.get(id)?.dropped).toBe(false);
    }
    expect(manifest.conversation).toMatch(/^chats\//);
    expect(manifest.model).toBe('glm-5.3');
    expect(manifest.usage).toMatchObject({ input: 900, output: 40 });
  });

  it('offers her journal_read with the layer that names it, and answers a call to it through the provider', async () => {
    const companion = provider();
    const h = harness({
      companion,
      reply: (call) => {
        const onToolCall = call.opts['onToolCall'] as ((name: string, args: string) => Promise<string>) | undefined;
        void onToolCall?.('journal_read', '{"day":"2026-11-24"}');
        return { text: 'Antwort.' };
      },
    });
    await h.engine.ask(ASK);

    expect((h.calls[0]!.opts['tools'] as ToolSpec[]).map((tool) => tool.name)).toContain('journal_read');
    expect(h.calls[0]!.messages[0]!.content).toContain('(journal_read)');
    expect(companion.calls).toEqual(['journal_read']);
  });

  it('a model without tools gets no journal layer — a prompt names a tool only when it rides the call (ADR-0071)', async () => {
    const h = harness({ companion: provider(), tools: false });
    await h.engine.ask(ASK);

    expect(h.calls[0]!.opts['tools']).toBeUndefined();
    expect(h.calls[0]!.messages[0]!.content).not.toContain('journal_read');
    expect(h.calls[0]!.messages[0]!.content).toContain('## Memory');
  });

  it('a provider that offers no companion (the tickets plugin before its setup) means the seed, as no provider does', async () => {
    const h = harness({ companion: provider({ layers: async () => null }) });
    await h.engine.ask(ASK);

    expect(h.calls[0]!.messages[0]!.content?.startsWith(SEED_IDENTITY.slice(0, 40))).toBe(true);
  });
});

describe('no provider: Drey’s own assistant answers', () => {
  it('names no companion, no crew and no memory it lacks, in the whole prompt', async () => {
    const h = harness();
    await h.engine.ask(ASK);
    const sent = h.calls[0]!.messages.map((message) => message.content ?? '').join('\n');
    expect(sent).toContain("say in one or two sentences that you are Pia, Drey's assistant");
    expect(sent).not.toMatch(/squirrel|headset|crew|ticket|journal|your memory|\bshe\b/i);
  });

  it('says the name the owner chose', async () => {
    const h = harness({ assistantName: () => 'Fennek' });
    await h.engine.ask(ASK);
    expect(h.calls[0]!.messages[0]!.content).toContain('You are Fennek, the assistant in Drey');
  });

  it('runs on the seed with no memory, journal or focus, and a follow-up replays the first turn as it was sent', async () => {
    const h = harness();
    const first = await h.engine.ask(ASK);
    await h.engine.ask({ ...ASK, question: 'Und weiter?', chatPath: first.chatPath });

    const [one, two] = h.calls;
    expect(one!.messages[0]!.content?.startsWith(SEED_IDENTITY.slice(0, 40))).toBe(true);
    expect(one!.messages[0]!.content).not.toContain('## Memory');
    // The second turn replays the first exactly as it was sent (req-349): the cached prefix holds.
    expect(two!.messages[1]!.content).toBe(one!.messages.at(-1)!.content);
    expect(two!.messages[0]!.content).toBe(one!.messages[0]!.content);
  });
});

/** req-844: on a concept the architect speaks; the companion's layers and journal stay out. */
describe('a concept turn is the architect’s (req-844)', () => {
  const CONCEPT = { ...ASK, note: { path: 'concepts/export.md', body: '---\nkind: concept\n---\n# Export\n' } };

  it('leaves her layers and her journal tool out, and carries the architect’s layer', async () => {
    const h = harness({ companion: provider() });
    await h.engine.ask(CONCEPT);
    const system = h.calls[0]!.messages[0]!.content ?? '';
    expect(system).not.toContain('## Who Pia is');
    expect(system).not.toContain('## Memory');
    expect(system).toContain('## The architect');
    expect(((h.calls[0]!.opts['tools'] as ToolSpec[] | undefined) ?? []).map((tool) => tool.name)).not.toContain('journal_read');
    expect(h.manifests[0]!.assembly.layers.map((layer) => layer.id)).not.toContain('identity');
  });

  it('says nothing of the seed where no companion is offered, and an ordinary note stays hers', async () => {
    const seeded = harness();
    await seeded.engine.ask(CONCEPT);
    expect(seeded.calls[0]!.messages[0]!.content).not.toContain(SEED_IDENTITY);
    const plain = harness({ companion: provider() });
    await plain.engine.ask({ ...ASK, note: { path: 'a.md', body: '# A\n' } });
    expect(plain.calls[0]!.messages[0]!.content?.startsWith('## Who Pia is')).toBe(true);
  });
});

/** Every situation of a note turn has one identity, and it stands first; what the owner wrote for his writers follows it. */
describe('who answers', () => {
  const CONCEPT_NOTE = { path: 'concepts/export.md', body: '---\nkind: concept\n---\n# Export\n' };
  const PLAIN_NOTE = { path: 'a.md', body: '# A\n' };
  const OWNER = '## The owner\n\nRobert is the owner.';
  const IDENTITIES = ['## Who Pia is', SEED_IDENTITY, '## The architect', REVIEW_SYSTEM];
  const systemOf = async (request: object, companion: CompanionLayersProvider | null): Promise<string> => {
    const h = harness({ companion });
    await h.engine.ask({ ...ASK, ...request });
    return h.calls[0]!.messages[0]!.content ?? '';
  };

  it.each([
    ['a question', {}, '## Who Pia is', SEED_IDENTITY],
    ['a note', { note: PLAIN_NOTE }, '## Who Pia is', SEED_IDENTITY],
    ['a concept', { note: CONCEPT_NOTE }, '## The architect', '## The architect'],
    ['a comment on a concept', { note: CONCEPT_NOTE, reply: 'In the thread.' }, '## The architect', '## The architect'],
    ['a review of a concept', { note: CONCEPT_NOTE, review: 'Check it.' }, REVIEW_SYSTEM, REVIEW_SYSTEM],
    ['a review of a note', { note: PLAIN_NOTE, review: 'Check it.' }, REVIEW_SYSTEM, REVIEW_SYSTEM],
  ])('%s: one identity, stated first, with a companion and without', async (_name, request, withCompanion, without) => {
    for (const [companion, identity] of [[provider(), withCompanion], [null, without]] as const) {
      const system = await systemOf(request, companion);
      expect(system.startsWith(identity)).toBe(true);
      expect(IDENTITIES.filter((text) => system.includes(text))).toEqual([identity]);
      if (identity !== '## Who Pia is' && identity !== SEED_IDENTITY) {
        expect(system).not.toMatch(/(?<!Settings → )\bPia\b/);
      }
      if (companion !== null) {
        expect(system.split(OWNER).length - 1, "the owner's own instructions reach every role once").toBe(1);
      }
    }
  });

  it("the owner's instructions stand right after the role of a concept and of a review", async () => {
    expect((await systemOf({ note: PLAIN_NOTE, review: 'Check it.' }, provider())).startsWith(`${REVIEW_SYSTEM}\n\n${OWNER}\n\n`)).toBe(true);
    expect((await systemOf({ note: CONCEPT_NOTE }, provider())).startsWith(`${conceptArchitect()}\n\n${OWNER}\n\n`)).toBe(true);
  });
});

/** ADR-0166: the one block of the companion's plugin that reaches the architect and the reviewers of a concept, by name. */
describe('what earlier work learned', () => {
  const CONCEPT_NOTE = { path: 'concepts/export.md', body: '---\nkind: concept\n---\n# Export\n' };
  const LESSON: EarlierLesson = { text: 'A folder can be missing when Drey starts.', from: 'Revisit · T-0018', byOwner: false, used: 0, date: '2026-12-20' };
  const asking = (lines: () => readonly EarlierLesson[]) => {
    const readers: string[] = [];
    return { readers, companion: provider({ lessons: async (reader) => (readers.push(reader), lines()) }) };
  };
  const systems = (h: ReturnType<typeof harness>): string[] => h.calls.map((call) => call.messages[0]!.content ?? '');
  const recorded = (h: ReturnType<typeof harness>) => parseChatNote([...h.files.values()][0]!).turns.filter((turn) => turn.role === 'user').map((turn) => turn.meta.lessons);

  it.each([
    ['the architect', {}, 'architect', conceptArchitect()],
    ['a reviewer', { review: 'Check it.' }, 'reviewer', REVIEW_SYSTEM],
  ])('%s gets it after the role and the owner’s instructions, and nothing else of hers', async (_name, request, reader, role) => {
    const { readers, companion } = asking(() => [LESSON]);
    const h = harness({ companion });
    await h.engine.ask({ ...ASK, note: CONCEPT_NOTE, ...request });
    const [system] = systems(h);
    expect(readers).toEqual([reader]);
    expect(system!.startsWith(`${role}\n\n## The owner\n\nRobert is the owner.\n\n## What earlier work learned\n\n`)).toBe(true);
    for (const hers of ['Who Pia is', '## Focus', '## Memory', 'journal']) {
      expect(system).not.toContain(hers);
    }
    expect(recorded(h)).toEqual([[{ text: LESSON.text, from: LESSON.from }]]);
  });

  it('is not asked for an ordinary note, its review, or a question without a note', async () => {
    const { readers, companion } = asking(() => [LESSON]);
    const h = harness({ companion });
    await h.engine.ask(ASK);
    await h.engine.ask({ ...ASK, note: { path: 'a.md', body: '# A\n' } });
    await h.engine.ask({ ...ASK, note: { path: 'a.md', body: '# A\n' }, review: 'Check it.' });
    expect(readers).toEqual([]);
    expect(systems(h).join('\n')).not.toContain('What earlier work learned');
  });

  it('leaves the prompt byte for byte as it is without a provider, with one that has none, and with one that fails', async () => {
    const sent = async (over: Partial<CompanionLayersProvider>) => {
      const h = harness({ companion: provider(over) });
      await h.engine.ask({ ...ASK, note: CONCEPT_NOTE });
      expect(recorded(h)).toEqual([undefined]);
      return h.calls[0]!.messages;
    };
    const before = await sent({});
    expect(before[0]!.content).not.toMatch(/earlier work|lesson/i);
    expect(await sent({ lessons: async () => [] })).toEqual(before);
    expect(await sent({ lessons: () => Promise.reject(new Error('no memory')) })).toEqual(before);
    const alone = harness();
    await alone.engine.ask({ ...ASK, note: CONCEPT_NOTE });
    expect(systems(alone)[0]).toBe(String(before[0]!.content).replace('\n\n## The owner\n\nRobert is the owner.', ''));
  });

  it('marks the conversation when one lies in a folder with text from others, before anything is sent (ADR-0152)', async () => {
    const h = harness({ companion: asking(() => [{ ...LESSON, foreign: 'Notes/mails' }]).companion });
    await h.engine.ask({ ...ASK, note: CONCEPT_NOTE });
    expect(parseChatNote([...h.files.values()][0]!).frontmatter.readForeign).toEqual(['Notes/mails']);
  });

  it('records them again only when the ones it sends changed, with the wording of that moment', async () => {
    let lines: EarlierLesson[] = [LESSON];
    const h = harness({ companion: asking(() => lines).companion });
    const { chatPath } = await h.engine.ask({ ...ASK, note: CONCEPT_NOTE });
    await h.engine.ask({ ...ASK, note: CONCEPT_NOTE, chatPath });
    lines = [{ ...LESSON, text: 'A folder may be gone.' }];
    await h.engine.ask({ ...ASK, note: CONCEPT_NOTE, chatPath });
    lines = [];
    await h.engine.ask({ ...ASK, note: CONCEPT_NOTE, chatPath });
    await h.engine.ask({ ...ASK, note: CONCEPT_NOTE, chatPath });
    expect(recorded(h)).toEqual([[{ text: LESSON.text, from: LESSON.from }], undefined, [{ text: 'A folder may be gone.', from: LESSON.from }], [], undefined]);
    expect(systems(h)[2]).toContain('- A folder may be gone.');
  });
});

/** H2 (ADR-0141): a journal note of a *Private* folder that `journal_read` lets through binds the conversation. */
describe('her journal binds the conversation (ADR-0141)', () => {
  const readingJournal = async (call: Call): Promise<LlmChatResult> => {
    const onToolCall = call.opts['onToolCall'] as ((name: string, args: string) => Promise<string>) | undefined;
    await onToolCall?.('journal_read', '{"day":"2026-11-24"}');
    return { text: 'Antwort.' };
  };
  const answerOf = (files: Map<string, string>) => parseChatNote([...files.values()][0]!).turns.filter((turn) => turn.role === 'assistant').at(-1);

  it('a call the provider reports as Private marks the answer meta.localOnly', async () => {
    const companion = provider({
      call: async (_name, _args, view) => {
        view?.readPrivate?.();
        return 'A Private day.';
      },
    });
    const h = harness({ companion, reply: readingJournal });
    await h.engine.ask(ASK);
    expect(answerOf(h.files)?.meta.localOnly).toBe(true);
  });

  it('a call that reports nothing leaves the answer unbound', async () => {
    const h = harness({ companion: provider(), reply: readingJournal });
    await h.engine.ask(ASK);
    expect(answerOf(h.files)?.meta.localOnly).toBeUndefined();
  });
});

it('keeps what an agent program read of its own conversation, and of which window', async () => {
  const usage = { inputTokens: 4, cacheReadTokens: 50_000, cacheCreationTokens: 1_000, outputTokens: 30 };
  const h = harness({ sessions: true, reply: () => ({ text: 'Antwort.', sessionRef: 's-1', usage, contextWindow: 200_000 }) });
  const first = await h.engine.ask(ASK);
  await h.engine.ask({ ...ASK, question: 'Und weiter?', chatPath: first.chatPath });
  expect(h.manifests.map(({ program }) => program)).toEqual([
    { tokens: 51_004, window: 200_000, turns: 0 },
    { tokens: 51_004, window: 200_000, turns: 2 },
  ]);
  expect(h.files.get(first.chatPath)?.split('"cacheReadTokens":50000')).toHaveLength(3);
});
