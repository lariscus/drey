/* eslint-disable @typescript-eslint/no-restricted-imports -- stands in for the host with its plugins: the Assistant's engine and the guides of two plugins */
/**
 * A question to the Assistant from its engine down to the guides, with a scripted model: the engine's own prompt, the
 * host's tools of the call, the registry, and the guides the plugins register themselves.
 */
import { answerText } from '../../shared/llm';
import { DEFAULT_APP_CONFIG } from '../../shared/config/defaults';
import type { AppConfig } from '../../shared/app-config';
import { VaultChatNoteStore } from '../../shared/conversation/vault-store';
import type { ChatMessage, LlmCapabilities, ToolSpec } from '../../shared/llm';
import type { MainPluginContext, SectionSearchProvider } from '../../shared/plugin-api';
import { extractInlineTags } from '../../shared/tag-grammar';
import { vaultAccessOf, type AccessWorkspace } from '../../shared/vault-tools';
import { ChatEngine, type ChatEnginePorts } from '../../plugins/assistant/main/chat-engine';
import { sdkChatOptions } from '../../plugins/assistant/main/sdk-chat-options';
export { viewsGuide } from '../../plugins/assistant/main/views-guide';
import tags from '../../plugins/tags/main/index';
import tasks from '../../plugins/tasks/main/index';
import { callTools, type ToolDeps } from './call-tools';
import { judgeRead } from './judge-read';
import { GuideRegistry, registerDreyGuides } from '../guides';

/** Where a note lies on disk when its name says another place. */
const LINKED: Readonly<Record<string, string>> = { 'open/linked.md': 'private/target.md' };
export const NOTES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  v1: {
    'open/a.md': '# A\n#harbour #winter-mode\n',
    'open/b.md': '# B\n#harbour\n',
    'private/diary.md': '# D\n#secret-illness #harbour\n',
    'closed/salary.md': '# S\n#denied-salary\n',
    'mails/offer.md': '# O\n#from-others\n',
    'chats/talk.md': '# T\n#only-in-a-chat\n',
    'open/linked.md': '# L\n#behind-a-link\n',
    'private/target.md': '# L\n#behind-a-link\n',
  },
  v2: { 'readme.md': '# R\n#second-folder\n' },
};
export const WORKSPACE: AccessWorkspace = {
  active: true,
  pia: { default: 'open', folders: { 'main/private': 'local', 'main/closed': 'none' } },
  foreign: ['main/mails'],
  sources: [
    { name: 'Home', kind: 'main', vaultId: 'v1' },
    { name: 'Repository', kind: 'repo', vaultId: 'v2' },
  ],
};
const VAULTS = Object.keys(NOTES).map((id) => ({ id, name: id, path: id, active: id === 'v1', exists: true, chatsDir: 'chats' }));

const vaultManager = {
  listVaults: () => VAULTS,
  listAllVaults: () => VAULTS,
  getActiveVaultId: () => 'v1',
  resolveVaultId: (id?: string) => id ?? 'v1',
  realPath: async (path: string, id: string) => (NOTES[id]?.[path] === undefined ? Promise.reject(Object.assign(new Error('ENOENT'), { code: 'ENOENT' })) : (LINKED[path] ?? path)),
  readFile: async (path: string, id: string) => ({ content: NOTES[id]?.[path] ?? '', modifiedMs: 1 }),
};
const readPoint = { readsPrivate: () => true, access: (flag: boolean) => vaultAccessOf([WORKSPACE], flag) };

const index = {
  whenIndexed: async () => [],
  tagsByNote: (id: string) => new Map(Object.entries(NOTES[id] ?? {}).map(([path, text]) => [path, extractInlineTags(text)])),
} as unknown as SectionSearchProvider;

/** The context the Tags and the Tasks plugin start with; `config` is the settings page's store. */
function pluginContext(guides: GuideRegistry, id: string, config: Map<string, unknown>, ends: Array<() => void>) {
  const handlers = new Map<string, (payload: unknown) => unknown>();
  const none = (): (() => void) => () => undefined;
  const ctx = {
    guides: { register: (guide: Parameters<GuideRegistry['register']>[1]) => ends.push(guides.register(id, guide)), list: () => guides.list() },
    config: { get: async (key: string) => config.get(key) },
    search: { registerTagStyles: none, queryProvider: () => index, notifyChanged: none },
    tasks: { registerTaskQuery: none },
    save: { onNoteSaved: none },
    appConfig: { get: () => DEFAULT_APP_CONFIG, onChange: none },
    app: { onMainWindowCreated: none },
    ipc: { handle: (name: string, run: (payload: unknown) => unknown) => handlers.set(name, run), emit: none },
    log: none,
    vault: {
      onChanged: none,
      listVaults: async () => VAULTS,
      sweepNotes: async () => [],
      access: async (flag: boolean) => readPoint.access(flag),
      judgeRead: (path: string, opts: { vaultId?: string; mayReadPrivate: boolean }) => judgeRead({ vaultManager, readPoint } as never, path, opts),
    },
  } as unknown as MainPluginContext;
  return { ctx, handlers };
}

export interface Asked {
  readonly prompt: string;
  readonly offered: readonly string[];
  /** What it is offered by now. */
  readonly merged: () => readonly string[];
  /** Runs a tool as the model would, inside this turn. */
  readonly call: (name: string, args: Record<string, unknown>) => Promise<string>;
}

/** Drey with the two plugins running, and a model that does what the spec says. */
export async function chatWithGuides({ caps = {}, limitMs }: { readonly caps?: Partial<LlmCapabilities>; readonly limitMs?: number } = {}) {
  const log: string[] = [];
  const guides = new GuideRegistry((message) => void log.push(message), limitMs);
  const plugins = [{ name: 'Tags', description: 'Colors #tags.', status: 'active' as const }, { name: 'Terminal', description: 'A terminal.', status: 'disabled' as const }];
  registerDreyGuides(guides, { assistant: () => 'Assistant', vaults: () => VAULTS, access: () => readPoint.access(false), config: () => DEFAULT_APP_CONFIG, plugins: () => plugins }, ['docs/manual/manual.md']);
  const settings = new Map<string, unknown>();
  const ends: Array<() => void> = [];
  const { ctx, handlers } = pluginContext(guides, 'tags', settings, ends);
  await tags.activate(ctx);
  await tasks.activate(pluginContext(guides, 'tasks', new Map(), []).ctx);

  const config: AppConfig = { ...DEFAULT_APP_CONFIG, llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, provider: 'openai-compat', model: 'm1' } };
  const deps = { appConfig: { get: () => config }, vaultManager, readPoint, guides, log: () => undefined } as unknown as ToolDeps;
  const toolsFor = (options: Parameters<typeof sdkChatOptions>[0]) => callTools(deps, sdkChatOptions(options), { companion: { readOnlyPaths: () => [] }, reader: { readsPrivate: true } });
  const files = new Map<string, string>();
  const store = new VaultChatNoteStore({
    read: async (path) => files.get(path) ?? Promise.reject(new Error(`missing ${path}`)),
    writeAnnounced: async (path, content) => void files.set(path, content),
    listMarkdownFiles: async () => [...files.keys()],
  });
  const ports: ChatEnginePorts = {
    readVaultText: async () => null,
    listVaults: async () => VAULTS,
    workspaces: async () => [WORKSPACE],
    activeVaultId: async () => 'v1',
    resolveAssetPath: () => null,
    picturesOf: async () => [],
    pagesOf: async () => [],
    onDelta: () => undefined,
    onReasoning: () => undefined,
    onToolEvent: () => undefined,
    tasksTool: () => null,
    proposeView: async ({ label, layout }) => ({ ok: true, label, layout, plan: { columns: [] } }),
    guides: () => guides.list(),
    toolSpecs: (options) => toolsFor(options).merged,
  };
  let script: (asked: Asked) => Promise<string> = async () => 'Answer.';
  const engine = new ChatEngine(
    store,
    () => config,
    async (messages: readonly ChatMessage[], options) => {
      const { merged, run } = toolsFor(options);
      const text = await script({
        prompt: String(messages[0]?.content),
        offered: merged.map((spec: ToolSpec) => spec.name),
        merged: () => merged.map((spec: ToolSpec) => spec.name),
        call: (name, args) => (run === null ? Promise.reject(new Error('no tools')) : run(name, JSON.stringify(args)).then(answerText)),
      });
      return { text };
    },
    () => ({ tools: true, streaming: false, sessions: false, modelListing: false, imageAttachments: false, ...caps }),
    ports,
  );
  return {
    guides,
    log,
    /** Settings, Tags: stores the roles and announces it, as the page does. */
    setRoles: async (roles: unknown) => {
      settings.set('prefixRoles', roles);
      await handlers.get('colors-changed')!(undefined);
    },
    /** The same for the further prefixes the owner colored. */
    setPrefixes: async (rows: unknown) => {
      settings.set('prefixColors', rows);
      await handlers.get('colors-changed')!(undefined);
    },
    switchTagsOff: () => ends.forEach((end) => end()),
    /** One question; what the script returns is the answer. */
    ask: async <T>(run: (asked: Asked) => Promise<T>, request: Record<string, unknown> = {}): Promise<T> => {
      let got: { readonly value: T } | null = null;
      script = async (asked) => {
        got = { value: await run(asked) };
        return 'Answer.';
      };
      await engine.ask({ question: 'q', note: { path: 'open/a.md', body: '# A\n', vaultId: 'v1' }, extraFiles: [], images: [], chatPath: null, noteKey: null, vaultIds: [], web: false, ...request });
      return got!.value;
    },
  };
}
