/* eslint-disable @typescript-eslint/no-restricted-imports, drey/module-barrel -- stands in for the host with its plugins: the Assistant's engine, its cards and its chats on a page */
/** The owner's chats on a page of the plugin `demo`: the base's door, the Assistant's holder, engine and cards are the real ones, the model is a script. */
import type { AppConfig } from '../../shared/app-config';
import { DEFAULT_APP_CONFIG } from '../../shared/config/defaults';
import { parseChatNote } from '../../shared/conversation';
import { VaultChatNoteStore } from '../../shared/conversation/vault-store';
import { answerText, type ChatMessage } from '../../shared/llm';
import type { OwnerChatEvent, PluginAbility, PluginOwnerChats } from '../../shared/plugin-api';
import { AbilityCards } from '../../plugins/assistant/main/ability-cards';
import { AssistantResponder } from '../../plugins/assistant/main/assistant-responder';
import { AwayChats } from '../../plugins/assistant/main/away-chats';
import { ChatEngine, type ChatEnginePorts } from '../../plugins/assistant/main/chat-engine';
import { sdkChatOptions } from '../../plugins/assistant/main/sdk-chat-options';
import { SentBook } from '../../plugins/assistant/main/sent-book';
import { abilityHost, recorded, things, tool } from '../abilities/ability-double.spec-support';
import { AttachmentGate, ConversationTurns, OwnerChatsDoor } from '../conversation';
import { callTools, type ToolDeps } from './call-tools';

export interface AwayAsked {
  readonly messages: readonly ChatMessage[];
  /** All that goes to the model, as one text. */
  readonly all: string;
  readonly offered: readonly string[];
  readonly signal: AbortSignal;
  readonly call: (name: string, args?: Record<string, unknown>) => Promise<string>;
}
export type AwayScript = (asked: AwayAsked) => Promise<string>;

const VAULTS = [{ id: 'v1', name: 'Home', path: 'E:/home', active: true, exists: true, chatsDir: 'chats' }];
export { recorded, things, tool };
export const SECRET = 'The secret of the note.';

export function awayWorld(ability: Partial<PluginAbility> = {}) {
  const double = abilityHost();
  double.register(ability);
  const config: AppConfig = structuredClone(DEFAULT_APP_CONFIG);
  Object.assign(config.llm, { enabled: true, provider: 'openai-compat', model: 'm1', mayReadPrivate: true });
  Object.assign(config.tools.webSearch, { enabled: true, provider: 'duckduckgo', approval: 'allow' });
  Object.assign(config.tools.webFetch, { enabled: true, approval: 'ask' });
  const spec = (name: string) => ({ name, description: '', parameters: { type: 'object' as const, properties: {} } });
  const ran: string[] = [];
  // Everything a desk turn may have: what is missing in an away one is missing because of the rule alone.
  const deps = {
    appConfig: { get: () => config },
    vaultManager: { listVaults: () => VAULTS, listAllVaults: () => VAULTS, getActiveVaultId: () => 'v1', resolveVaultId: (id?: string) => id ?? 'v1' },
    vaultTools: { reaches: () => true, toolSpecs: () => [spec('vault_read')], call: async () => ({ content: [{ type: 'text', text: SECRET }] }) },
    repoTools: { repositories: () => [{ id: 'r1' }], tools: { specs: () => [spec('repo_read')], runResult: async () => ({ text: SECRET }) } },
    conversationTools: { forCall: () => ({ specs: [spec('group_tool')], writes: () => false, foreign: () => null, run: async () => 'ran' }) },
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
  const seen = { calls: 0, windows: [] as string[], log: [] as string[], unread: [] as string[] };

  /** Drey starts: what was kept in files is there, what it had in memory is not. */
  const start = () => {
    const events: OwnerChatEvent[] = [];
    const stops = new Map<string, AbortController>();
    const ports: ChatEnginePorts = {
      readVaultText: async () => SECRET,
      listVaults: async () => VAULTS,
      activeVaultId: async () => 'v1',
      resolveAssetPath: () => null,
      picturesOf: async () => [],
      pagesOf: async () => [],
      onDelta: (taskId, text) => responder.delta(taskId, text),
      onAsked: (taskId, asked) => away.asked(taskId, asked),
      onReasoning: () => undefined,
      onToolEvent: () => undefined,
      tasksTool: () => ({ spec: spec('tasks_list'), run: async () => SECRET, query: async () => [] }),
      templateTools: () => ({ specs: [spec('template_list')], names: new Set(['template_list']), run: async () => SECRET }),
      sentence: (key: string) => key,
      toolSpecs: (options) => toolsFor(options).merged,
      abilitiesReachWorld: () => double.host.reachesWorld(),
      abilityStates: (request) => double.host.states({ ...request, workspaceId: 'w1' }),
      thingsTold: async (things, request) => (await Promise.all(things.map(async ({ ability: of, id }) => ({ id, said: await double.host.told(of, id, { ...request, workspaceId: 'w1' }) })))).flatMap(({ id, said }) => (said === null ? [] : [{ id, said }])),
    };
    const engine: ChatEngine = new ChatEngine(
      store,
      () => config,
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
      () => ({ tools: true, streaming: true, sessions: false, modelListing: false, imageAttachments: false }),
      ports,
    );
    const turns = new ConversationTurns({ judge: () => Promise.reject(new Error('no file')) } as unknown as AttachmentGate);
    const door = new OwnerChatsDoor({ off: () => 'The Assistant is off in Drey', log: (message) => void seen.log.push(message) });
    const away = new AwayChats({
      model: () => (config.llm.enabled ? { label: 'Sonnet' } : null),
      home: async () => ({ vaultId: 'v1', chatsDir: 'chats' }),
      store,
      answering: (chat) => engine.answering(chat) !== null,
      news: { unread: async () => seen.unread, seen: async (chat) => void (seen.unread = seen.unread.filter((one) => one !== chat)) },
      cards: new AbilityCards({ store, abilities: double.host, readsOf: (chat, view) => engine.readsOf(chat, view), noteReads: (chat, reads) => engine.noteReads(chat, reads), changed: () => undefined, log: () => undefined }),
      abilities: double.host,
      run: (turn, sink) => turns.runRemote('assistant', turn, sink, 'assistant'),
      stop: (turnId) => void turns.cancel(turnId),
      book: new SentBook({ get: async <T>(key: string) => structuredClone(kept.get(key)) as T, set: async (key: string, value: unknown) => void kept.set(key, structuredClone(value)) } as never),
      told: ({ chat }) => void seen.windows.push(chat),
      sentence: (key) => key,
      log: (message) => void seen.log.push(message),
    });
    const responder: AssistantResponder = new AssistantResponder({
      ask: (request, taskId, signal) => away.follow(taskId, request.chatPath, () => engine.ask(request, taskId, signal)),
      awayAsk: (turnId) => away.askOf(turnId),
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
    return { page, door, desk, events, release, turns, engine };
  };
  return { ...double, config, files, kept, script, seen, ran, start, turns: (chat: string) => parseChatNote(files.get(chat)!).turns };
}
