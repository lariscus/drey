/* eslint-disable @typescript-eslint/no-restricted-imports, drey/module-barrel -- stands in for the host with its plugins: the Assistant's engine, its cards and its chats on a page */
/** The owner's chats on a page of the plugin `demo`: the base's door, the Assistant's holder, engine and cards are the real ones, the model is a script. */
import { firstProfiles, type AppConfig } from '../../shared/app-config';
import { DEFAULT_APP_CONFIG } from '../../shared/config/defaults';
import { mainSettingsOf } from '../../shared/config/plugin-settings';
import { parseChatNote } from '../../shared/conversation';
import { VaultChatNoteStore } from '../../shared/conversation/vault-store';
import { answerText, type ChatMessage } from '../../shared/llm';
import { PDF_NAMED } from '../../shared/pdf-text';
import type { OwnerChatEvent, PluginAbility, PluginOwnerChats } from '../../shared/plugin-api';
import { AbilityCards } from '../../plugins/assistant/main/ability-cards';
import { AssistantResponder } from '../../plugins/assistant/main/assistant-responder';
import { AwayChats } from '../../plugins/assistant/main/away-chats';
import { AwayFiles } from '../../plugins/assistant/main/away-files';
import { AwayProfiles } from '../../plugins/assistant/main/away-profiles';
import { withDayEntryCard, type DayEntryPort } from '../../plugins/assistant/main/day-entry-tool';
import { ChatEngine, type ChatEnginePorts } from '../../plugins/assistant/main/chat-engine';
import { NewsBooks } from '../../plugins/assistant/main/news-books';
import { PluginNews, TOGETHER_MS, TYPING_MS } from '../../plugins/assistant/main/plugin-news';
import { sdkChatOptions } from '../../plugins/assistant/main/sdk-chat-options';
import { SentBook } from '../../plugins/assistant/main/sent-book';
import type { AwayRun } from '../../plugins/assistant/shared/away';
import { askBlocks } from '../../plugins/assistant/shared/ask-turn';
import { abilityHost, recorded, things, tool } from '../abilities/ability-double.spec-support';
import { AttachmentGate, ConversationTurns, OwnerChatsDoor, TurnProfiles } from '../conversation';
import { callTools, type ToolDeps } from './call-tools';

export interface AwayAsked {
  readonly messages: readonly ChatMessage[];
  /** All that goes to the model, as one text. */
  readonly all: string;
  /** The pictures that go to the model. */
  readonly pictures: readonly unknown[];
  readonly offered: readonly string[];
  readonly signal: AbortSignal;
  readonly call: (name: string, args?: Record<string, unknown>) => Promise<string>;
}
export type AwayScript = (asked: AwayAsked) => Promise<string>;

const VAULTS = [{ id: 'v1', name: 'Home', path: 'E:/home', active: true, exists: true, chatsDir: 'chats' }];
export { recorded, things, TOGETHER_MS, tool, TYPING_MS };
export const SECRET = 'The secret of the note.';

export function awayWorld(ability: Partial<PluginAbility> = {}) {
  const double = abilityHost();
  double.register(ability);
  const config: AppConfig = structuredClone(DEFAULT_APP_CONFIG);
  Object.assign(config.llm, { enabled: true, provider: 'openai-compat', model: 'm1', mayReadPrivate: true });
  Object.assign(config.tools.webSearch, { enabled: true, provider: 'duckduckgo', approval: 'allow' });
  Object.assign(config.tools.webFetch, { enabled: true, approval: 'ask' });
  config.profiles = firstProfiles('confirm');
  const profiles = new TurnProfiles({ settings: () => config, pluginModel: () => null });
  const spec = (name: string) => ({ name, description: '', parameters: { type: 'object' as const, properties: {} } });
  const ran: string[] = [];
  // Everything a desk turn may have: what is missing in an away one is missing because of the rule alone.
  const deps = {
    appConfig: { get: () => config },
    turnProfiles: profiles,
    vaultManager: { listVaults: () => VAULTS, listAllVaults: () => VAULTS, getActiveVaultId: () => 'v1', resolveVaultId: (id?: string) => id ?? 'v1' },
    vaultTools: { reaches: () => true, toolSpecs: () => [spec('vault_read')], call: async () => ({ content: [{ type: 'text', text: SECRET }] }) },
    repoTools: { repositories: () => [{ id: 'r1' }], tools: { specs: () => [spec('repo_read')], runResult: async () => ({ text: SECRET }) } },
    conversationTools: { forCall: () => ({ specs: [spec('group_tool')], pluginOf: () => null, writes: () => false, foreign: () => null, run: async () => 'ran' }) },
    readPoint: { readsPrivate: () => true, access: () => undefined },
    assistantToolbox: { specs: (tabs: boolean) => [spec('web_search'), spec('web_fetch'), spec('mcp__mail__send'), ...(tabs ? [spec('web_tabs_list')] : [])], runResult: async (name: string) => (ran.push(name), { text: 'found' }) },
    abilities: double.host,
    turnProject: { listVaults: () => VAULTS, activeVaultId: () => 'v1', workspaceId: () => 'w1' },
    log: () => undefined,
  } as unknown as ToolDeps;
  const toolsFor = (options: Parameters<typeof sdkChatOptions>[0]) => callTools(deps, sdkChatOptions(options), { companion: { readOnlyPaths: () => [] }, reader: { readsPrivate: true } });
  const files = new Map<string, string>();
  const kept = new Map<string, unknown>();
  const store = new VaultChatNoteStore({
    read: async (path: string) => files.get(path) ?? Promise.reject(new Error(`missing ${path}`)),
    writeAnnounced: async (path: string, content: string) => void files.set(path, content),
    listMarkdownFiles: async () => [...files.keys()],
    remove: async (path: string) => void files.delete(path),
  } as never);
  const script: { run: AwayScript } = { run: async () => 'Answer.' };
  const seen = { calls: 0, windows: [] as string[], log: [] as string[], unread: [] as string[], speaksUp: true, runs: [] as readonly AwayRun[] };
  /** The files of pictures, and whether the model sees any. */
  const pictures = { files: new Map<string, Uint8Array>(), see: true, vaults: new Set<string>() };

  /** Today's daily note as the writer of the desk would fill it. */
  const day = { entries: [] as string[], add: async (text: string): Promise<'written' | 'unsure'> => (day.entries.push(text), 'written') };
  const dayEntry: DayEntryPort = { add: (text) => day.add(text), t: (key, params) => [key, ...Object.values(params ?? {})].join(' '), log: (message) => void seen.log.push(message) };
  const pressable = withDayEntryCard(double.host, dayEntry);

  /** Drey starts: what was kept in files is there, what it had in memory is not. */
  const start = () => {
    const events: OwnerChatEvent[] = [];
    const stops = new Map<string, AbortController>();
    const ports: ChatEnginePorts = {
      readVaultText: async () => SECRET,
      listVaults: async () => VAULTS,
      activeVaultId: async () => 'v1',
      resolveAssetPath: (path) => (pictures.files.has(path) ? path : null),
      picturesOf: async (paths) => (pictures.see ? paths.map((path) => ({ kind: 'image' as const, mimeType: 'image/png', data: Buffer.from(pictures.files.get(path)!).toString('base64') }) as never) : null),
      pagesOf: async () => [],
      onDelta: (taskId, text) => responder.delta(taskId, text),
      onAsked: (taskId, asked) => away.asked(taskId, asked),
      onReasoning: () => undefined,
      onToolEvent: () => undefined,
      tasksTool: () => ({ spec: spec('tasks_list'), run: async () => SECRET, query: async () => [] }),
      sentence: (key: string) => key,
      dayEntry,
      toolSpecs: (options) => toolsFor(options).merged,
      abilityRan: (chat, done, order) => news.asked(chat, done, order),
      abilitiesReachWorld: () => double.host.reachesWorld(),
      abilityStates: (request) => double.host.states({ ...request, workspaceId: 'w1' }),
      thingsTold: async (things, request) => (await Promise.all(things.map(async ({ ability: of, id }) => ({ id, said: await double.host.told(of, id, { ...request, workspaceId: 'w1' }) })))).flatMap(({ id, said }) => (said === null ? [] : [{ id, said }])),
    };
    const engine: ChatEngine = new ChatEngine(
      store,
      (as) => mainSettingsOf(as === undefined ? profiles.get() : profiles.as(as)),
      async (messages, options) => {
        seen.calls += 1;
        const { merged, run } = toolsFor(options);
        const stop = stops.get(options!.taskId!) ?? new AbortController();
        stops.set(options!.taskId!, stop);
        const toolTrace: ChatMessage[] = [];
        let id = 0;
        const text = await script.run({
          messages,
          all: JSON.stringify(messages),
          pictures: options?.attachments ?? [],
          offered: merged.map(({ name }) => name),
          signal: stop.signal,
          call: async (name, args = {}) => {
            const call = { id: `t${++id}-${seen.calls}`, name, argsJson: JSON.stringify(args) };
            options?.onToolEvent?.({ phase: 'start', ...call });
            const content = answerText(await run!(name, call.argsJson));
            toolTrace.push({ role: 'assistant', content: null, tool_calls: [{ id: call.id, type: 'function', function: { name, arguments: call.argsJson } }] }, { role: 'tool', tool_call_id: call.id, content });
            return content;
          },
        });
        options?.onDelta?.(text);
        return { text, toolTrace };
      },
      () => ({ tools: true, streaming: true, sessions: false, modelListing: false, imageAttachments: true }),
      ports,
    );
    const turns = new ConversationTurns({ judge: () => Promise.reject(new Error('no file')) } as unknown as AttachmentGate, () => undefined, (work) => work(), profiles);
    const door = new OwnerChatsDoor({ off: () => 'The Assistant is off in Drey', log: (message) => void seen.log.push(message) });
    const picker = new AwayProfiles({ profiles: () => mainSettingsOf(config).allProfiles, answers: (view) => engine.answers(view), check: (as) => profiles.within(as, async () => undefined) });
    const books = { get: async <T>(key: string) => structuredClone(kept.get(key)) as T, set: async (key: string, value: unknown) => void kept.set(key, structuredClone(value)) };
    const news: PluginNews = new PluginNews({
      enabled: () => config.llm.enabled,
      speaksUp: () => seen.speaksUp,
      abilities: double.host,
      home: async () => ({ vaultId: 'v1', vaultIds: ['v1'], workspaceId: 'w1' }),
      store,
      newChat: () => ({ provider: 'openai-compat', model: 'm1' }),
      turns: { mayReadPrivate: (chat) => engine.mayReadPrivate(chat), answering: (chat) => engine.answering(chat), between: (chat, write) => engine.between(chat, write), noteReads: (chat, reads) => engine.noteReads(chat, reads) },
      books: new NewsBooks(books as never),
      sentence: (why) => why,
      told: ({ chat }) => void seen.windows.push(chat),
      answer: (chat, back, turn) => away.answerOwn(chat, back, turn),
      reportTitle: (title) => `Report: ${title}`,
      log: (message) => void seen.log.push(message),
    });
    double.host.onChange(news.look);
    const away: AwayChats = new AwayChats({
      answers: (view) => picker.of(view),
      profiles: () => picker.ofNewChat(),
      model: () => (config.llm.enabled ? { label: 'Sonnet' } : null),
      home: async () => ({ vaultId: 'v1', chatsDir: 'chats' }),
      store,
      answering: (chat) => engine.answering(chat) !== null,
      news: { unread: async () => seen.unread, seen: async (chat) => void (seen.unread = seen.unread.filter((one) => one !== chat)) },
      cards: new AbilityCards({ store, abilities: pressable, readsOf: (chat, view) => engine.readsOf(chat, view), noteReads: (chat, reads) => engine.noteReads(chat, reads), ran: (chat, done, order) => news.asked(chat, done, order), changed: () => undefined, log: () => undefined }),
      abilities: pressable,
      run: (turn, sink) => turns.runRemote('assistant', turn, sink, 'assistant'),
      runOwn: (turn, sink) => turns.runDesk('assistant', turn, sink, 'assistant'),
      atDesk: ({ turnId, chat, text, answers }) => {
        const request = { question: text, note: null, extraFiles: [], images: [], chatPath: chat, noteKey: null, vaultIds: ['v1'], web: true, answers: [...answers], typed: true as const };
        return turns.runDesk('assistant', { turnId, conversation: { id: chat }, text, vaults: ['v1'], web: true, blocks: askBlocks(request) }, { delta: () => undefined, reasoning: () => undefined, step: () => undefined }, 'assistant');
      },
      stop: (turnId) => void (turns.cancel(turnId) || stops.get(turnId)?.abort(Object.assign(new Error('stopped'), { name: 'AbortError' }))),
      runs: (runs) => void (seen.runs = runs),
      pictures: {
        save: async (bytes, ext, beside, vaultId, named) => {
          const name = `attachments/${named ?? `${pictures.files.size + 1}.${ext}`}`;
          pictures.vaults.add(vaultId);
          pictures.files.set(`${beside.slice(0, beside.lastIndexOf('/') + 1)}${name}`, bytes);
          return name;
        },
        drop: async (path) => void pictures.files.delete(path),
      },
      files: new AwayFiles({
        vaults: async () => ['v1'],
        judge: async (path) => ({ closed: pictures.files.has(path) ? null : 'gone', private: false }),
        landing: async (path) => path,
        list: async () => [...pictures.files.keys()],
        load: async (path) => pictures.files.get(path)!,
      }),
      book: new SentBook(books as never),
      told: ({ chat }) => void seen.windows.push(chat),
      sentence: (key, params) => (params === undefined ? key : `${key} ${params.path}`),
      log: (message) => void seen.log.push(message),
    });
    const responder: AssistantResponder = new AssistantResponder({
      ask: (request, taskId, signal) => away.follow(taskId, request.chatPath, () => engine.ask(request, taskId, signal)),
      awayAsk: (turnId) => away.askOf(turnId),
      admit: async (files) => ({ admitted: files.map((file) => ({ kind: 'file' as const, ...file, text: PDF_NAMED })), refused: [] }),
      profileOf: async (request, turnId) => {
        const as = await engine.profileOf(request);
        await profiles.within(as, async () => undefined).catch((error: Error) => {
          away.refuse(turnId, error.message);
          throw error;
        });
        return as;
      },
      cancel: (taskId) => {
        const stop = stops.get(taskId) ?? new AbortController();
        stops.set(taskId, stop);
        stop.abort(Object.assign(new Error('stopped'), { name: 'AbortError' }));
      },
    });
    turns.register(responder, 'assistant');
    const track = (off: () => void) => off;
    const release = door.of('assistant', track).hold(away);
    const page: PluginOwnerChats = door.of('demo', track);
    page.onChange((event) => void events.push(event));
    const desk = (question: string, chatPath: string | null, more: Record<string, unknown> = {}) => away.follow('desk', chatPath, () => engine.ask({ question, note: null, extraFiles: [], images: [], chatPath, noteKey: null, vaultIds: ['v1'], web: true, ...more }, 'desk'));
    return { page, door, desk, news, events, release, turns, engine, stop: (chat: string) => away.stop(chat) };
  };
  return { ...double, config, files, kept, script, seen, ran, pictures, day, start, turns: (chat: string) => parseChatNote(files.get(chat)!).turns };
}
