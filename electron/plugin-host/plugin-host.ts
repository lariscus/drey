/**
 * The main-process plugin host (ADR-0044): discovery → gated activation →
 * a per-plugin `MainPluginContext`, plus the method allowlist the fixed
 * `plugin:invoke` channel routes to, and the registries base seams fire
 * (save hooks, vault hooks, the section-search provider MCP reads).
 *
 * Trust model: a plugin's main entry runs in-process with full Node. The
 * host's job is not to contain it — it is to make activation *failures*
 * survivable (a throwing plugin quarantines as `failed`, the app
 * continues), to namespace what plugins can register, and to give every
 * plugin a lifecycle (activate/deactivate + will-quit).
 */
import type { RuledWorkspace } from '../../packages/workspace/src/registered';
import type { JudgeChat } from '../conversation';
import type { PrepareWorkspace } from '../../shared/plugin-api/workspace-types';
import type { NoteHistoryPlace } from '../../packages/workspace/src/note-history/note-history-store';
import { pathToFileURL } from 'node:url';
import { existsSync } from 'node:fs';
import * as path from 'node:path';
import { app, shell, webContents, type BrowserWindow } from 'electron';
import { i18n, withOwnedNames, type Catalog } from '../../shared/i18n';
import { readPluginCatalog, TextAreas } from './plugin-catalog';
import { developmentStandIns, standInsOf } from '../development-stand-ins';
import { PluginDialogs } from './plugin-dialogs';
import { moveFileToBin } from './plugin-files';
import { ShownFolders } from '../shown-folders';
import { settleExchanges } from './plugin-exchange';
import type { ServiceOpenTarget } from '../../shared/service-open';
import { refuseTaken } from '../../shared/taken-id';
import type { CommentDocumentRegistry } from '../../shared/comment-documents';
import { mainSettingsOf } from '../../shared/config/plugin-settings';
import {
  PLUGIN_IPC_CHANNELS,
  type CompanionLayersProvider,
  type MainPluginContext,
  type MainPluginModule,
  type PluginIpcEventPayload,
  type PluginIpcInvokePayload,
  type PluginManifest,
  type NoteFilingApi,
  type SaveHook,
  type SaveHookResult,
  type SectionSearchProvider,
  type TagStyles,
  type SectionSearchScope,
  type TaskQueryProvider,
  type DrawingEngine,
  type TagSearchQuery,
  type TextMatchOptions,
  type Unsubscribe,
  type VaultChangeEvent,
  type LlmModelListing,
} from '../../shared/plugin-api';
import { PROVIDER_PRESETS } from '../../shared/app-config';
import { pluginModelOf } from '../../shared/config/plugin-model';
import type { OpenTabChange, OpenTabOutcome } from '../../shared/change-in-tab';
import { pageWholeResult, parseSectionPageRequest } from '../../shared/section-search-page';
import type { AppConfigStore } from '../app-config';
import { NoteSweeper } from '../note-sweeper';
import { perfTrace } from '../perf-trace';
import type { LlmClient, LlmTaskRegistry } from '../llm';
import { IPC_CHANNELS, type PluginListing, type VaultRegistration } from '../../shared/ipc-api';
import type { PluginMcpTools, VaultTools } from '../mcp';
import type { AssistantToolbox } from '../mcp-client';
import type { ClientCertificateDoor } from '../client-certificates';
import type { WebTabs } from '../web-tabs/web-tabs';
import type { RepoRef, RepoTools } from '../../shared/repo-tools';
import { LiveSwitch } from './live-switch';
import { releasedRepoTools } from './released-repo-tools';
import type { VaultManager } from '../vault-manager';
import type { VaultChangeAnnouncer } from '../vault-change-announcer';
import { ManagedVaults } from './managed-vaults';
import { sendToWindow } from './window-event';
import { CommandRunnerSlot } from './command-runner-slot';
import type { DocumentRoutes } from './document-routes';
import { PluginConfigStore } from './plugin-config-store';
import {
  assistantVaultOptions,
  buildLlmContext,
  buildVaultContext,
} from './plugin-context';
import { endInTime, PLUGIN_END_LIMIT_MS, PLUGIN_START_LIMIT_MS, PluginRegistrations, startInTime, StartTooLongError } from '../../shared/plugin-lifetime';
import type { ReadPoint } from '../access/read-point';
import type { PicturesForCalls } from '../pictures';
import type { BudgetService } from '../budget';
import { pluginOfPart, type DreyService, type PluginOfPart } from '../service';
import type { ChatNoteStore, ConversationTitles } from '../../shared/conversation';
import type { Abilities } from '../abilities';
import type { ModelSources } from '../plugin-models';
import type { GuideRegistry } from '../guides';
import type { PluginAbilities } from '../../shared/plugin-api/ability-chat';
import type { PluginMemory } from '../../shared/plugin-api/memory';
import type { PluginSkills } from '../../shared/plugin-api/skills';
import { registerToolGroup, type ConversationTools, type ConversationTurns, OwnerChatsDoor, type TurnProfiles, type TurnProject, chatNotesFor } from '../conversation';
import { toolCaller } from '../mcp';
import {
  discoverPlugins,
  pluginIdPattern,
  type DiscoveredPlugin,
} from './plugin-discovery';
import { hostVersions, pluginsStoppedBy, type HostVersions } from './plugin-requirements';

interface ActivatedPlugin {
  readonly discovered: DiscoveredPlugin;
  /** Registered `ipc.handle` methods. */
  readonly methods: Map<string, (payload: unknown, windowId: number) => unknown>;
  /** Everything the context let it register; its end takes these back. */
  readonly registrations: PluginRegistrations;
  /** What guards files against the tools (document routes, the companion's files): at the quit it stays until every end is over. */
  readonly guards: PluginRegistrations;
  readonly willQuitCallbacks: Array<() => void>;
  readonly quitGuards: Array<() => Promise<boolean>>;
  /** What a guard says would end with Drey now. */
  readonly quitEndings: Array<() => Promise<string | null>>;
  /** Its parts of Drey Service, and who opens what a notification of one names. */
  readonly serviceParts: Set<string>;
  readonly openRequestCallbacks: Array<(open: string) => void>;
  module: PluginMainModule | null;
  /** Its `deactivate` was called: it runs once, however the plugin ended. */
  ended: boolean;
}

/** The narrowed shape of an activated plugin's default export. */
interface PluginMainModule {
  activate: (ctx: MainPluginContext) => void | Promise<void>;
  deactivate?: () => void | Promise<void>;
}


/** The manifests of what Drey ships, a development folder that stands in for it included. */
const shipped = (found: readonly DiscoveredPlugin[]): PluginManifest[] => found.filter((plugin) => plugin.builtin || plugin.replacesBuiltin).map((plugin) => plugin.manifest);
const installed = (found: readonly DiscoveredPlugin[]): PluginManifest[] => found.filter((plugin) => !plugin.builtin && !plugin.replacesBuiltin).map((plugin) => plugin.manifest);

/** A main half of the base with the same reach and the same guards as a plugin's. */
export interface BasePart {
  readonly manifest: PluginManifest;
  readonly module: MainPluginModule;
}

export interface PluginHostDeps {
  /** Drey's side of Drey Service, which takes the plugins' parts (`ctx.service`). */
  readonly dreyService: Pick<DreyService, 'register'>;
  /** Parts of the base that run on a plugin's context, started before the first plugin and never listed as one. */
  readonly baseParts?: readonly BasePart[];
  readonly builtinRoot: string;
  readonly userRoot: string;
  readonly extraRoot: string | null;
  /** Whether this is the only Drey on the user data. Another one may be in the middle of an install, so only this one tidies up after installs. */
  readonly ownsUserData: boolean;
  /** `ctx.plugins` of the plugin with this name (SDK 1.264). */
  readonly pluginsFor: (askedBy: string) => MainPluginContext['plugins'];
  /** The verdict on a skill of a folder the owner connected (ADR-0204); null: the place is none of one. */
  readonly packagedSkill?: (at: { readonly vaultId?: string; readonly path: string }, reader: { readonly mayReadPrivate: boolean }) => Promise<{ readonly closed: string | null; readonly private: boolean; readonly foreign?: string } | null>;
  /** The tool servers of those folders, beside the ones in the settings. */
  readonly packagedServers?: () => readonly { readonly enabled: boolean }[];
  readonly getMainWindow: () => BrowserWindow | null;
  readonly vaultManager: VaultManager;
  readonly appConfig: AppConfigStore;
  /** The provider router (ADR-0047) -- plugins always go through it. */
  readonly llm: LlmClient;
  readonly llmTasks: LlmTaskRegistry;
  /**
   * The base vault tool set (ADR-0021), wired into `ctx.llm.chat` when a
   * plugin asks for it (`vaultTools: true`) — the assistant plugin's Ask
   * loop runs `vault_search`/`vault_read`/`vault_write` in-process, exactly
   * as the pre-conversion ActionRunner did. The tools stay base; the plugin
   * never gets the instance itself.
   */
  readonly vaultTools: VaultTools;
  /**
   * The plugin-managed vault registry (SDK 1.32, ADR-0082): `ctx.vault
   * .markManaged` writes here, the git plugin's read-only guard reads
   * through `ctx.vault.managedBy`. Base-owned so plugins never talk to
   * each other (ADR-0044).
   */
  readonly managedVaults: ManagedVaults;
  /** Documents a plugin writes through its own engine (SDK 1.44, E14-4c): the editor save is routed, other writes refused. */
  readonly documentRoutes: DocumentRoutes;
  /** The documents of plugins that take comments (ADR-0163), as the vault tools read them. */
  readonly commentDocuments: Pick<CommentDocumentRegistry, 'register'>;
  /**
   * Registers an existing folder as a vault AND runs the same round the
   * `vaultAdd` IPC handler runs — watcher sync + one full refresh — for
   * `ctx.vault.register` (SDK 1.33, T-0045). The refresh round is what
   * makes every vault-keyed surface follow: the Files panel grows the
   * vault, and Source control drops the discovered twin for the vault's
   * own entry.
   */
  readonly registerVaultAt: (path: string) => Promise<VaultRegistration>;
  /**
   * The assistant's external tool set (ADR-0063): `web_fetch` + the
   * user's MCP servers, wired in when a plugin passes `externalTools`.
   */
  readonly assistantToolbox?: AssistantToolbox;
  /** SDK 1.246: who reads a page in a tab. */
  readonly webTabs?: WebTabs;
  /** SDK 1.246: which question for a certificate the owner answers. */
  readonly certificates?: Pick<ClientCertificateDoor, 'register'>;
  /**
   * The repository tools (req-611, SDK 1.111 `repoTools`): read-only reads over the open workspace's
   * repositories; `repositories()` names the ones on this device, none outside a workspace.
   */
  readonly repoTools?: { readonly tools: RepoTools; repositories(mayReadPrivate?: boolean): readonly RepoRef[] };
  /**
   * The one read point of this process (`electron/access/read-point.ts`): the reader of a call — its connection's flag
   * with the model it picked — and the rights as that reader reads them. Required: no host without a gate.
   */
  readonly readPoint: Pick<ReadPoint, 'readsPrivate' | 'access' | 'folders' | 'route'>;
  /** The pictures a call may show its model. Absent (a spec): none. */
  readonly pictures?: PicturesForCalls;
  /**
   * The plugin-tool registry of Drey's own MCP server (SDK 1.29, M85):
   * A tool group with `mcp` puts a provider here; the server lists and
   * routes the tools beside the vault tools.
   */
  readonly mcpTools: PluginMcpTools;
  /** The confirmation diff as a plain question (`ctx.vault.confirmWrite`). */
  readonly confirmWrite?: (request: {
    path: string;
    before: string;
    after: string;
    mode: 'overwrite' | 'append' | 'create' | 'reply';
    origin?: 'assistant';
    reason?: 'private-read';
    foreign?: readonly string[];
    vaultId?: string;
    vaultName?: string;
  }, signal?: AbortSignal) => Promise<boolean>;
  /** An open tab's buffer, asked of the editor (`ctx.vault.openTab`, SDK 1.93); absent = no editor to ask. */
  /** `ctx.vault.newWorkspacesIn` (SDK 1.103, req-526): this device's *New workspaces in*, null before the first workspace. */
  readonly newWorkspacesIn?: () => string | null;
  /** `ctx.vault.onNewWorkspaceFolder` (SDK 1.212): what runs in the folder of a workspace being made; absent = this host makes none. */
  readonly prepareNewWorkspaces?: (prepare: PrepareWorkspace) => Unsubscribe;
  /** `ctx.vault.historyPlace` (SDK 1.178, ADR-0060): the note history's folder and limits. */
  readonly noteHistoryPlace?: () => NoteHistoryPlace;
  /** ADR-0235: the workspaces as another program gets them, with the place of their skills; absent in specs: as the vaults hold them. */
  readonly registeredWorkspaces?: () => readonly RuledWorkspace[];
  /** `ctx.vault.moveNote` (SDK 1.140, req-812): the owner's confirmed rename of Pia's card, through the base's `vault_move`. */
  readonly moveNote?: (input: { readonly vaultId: string; readonly from: string; readonly to: string }) => Promise<{ readonly ok: true; readonly path: string; readonly text: string } | { readonly ok: false; readonly error: string }>;
  /** `ctx.vault.filing` (SDK 1.248): a text becomes a note where the owner says. */
  readonly noteFiling?: NoteFilingApi;
  readonly peekOpenDoc?: (vaultId: string, path: string) => Promise<{ readonly content: string; readonly dirty: boolean } | null>;
  /** Makes a change in an open tab and saves it from there, the tab left where it is (`ctx.vault.writeOpenTab`, SDK 1.207). */
  readonly applyOpenDoc?: (vaultId: string, path: string, change: OpenTabChange, origin: string) => Promise<OpenTabOutcome>;
  /** The open files with unsaved changes (`ctx.vault.unsavedTabs`, SDK 1.196); null when no editor answered. */
  readonly unsavedOpenDocs?: () => Promise<readonly { readonly vaultId: string | null; readonly path: string }[] | null>;
  /** The daily note of a day in the active vault, created from the template when absent (`ctx.vault.ensureDailyNote`, SDK 1.115). */
  readonly ensureDailyNote?: (date: string) => Promise<{ readonly path: string; readonly vaultId: string; readonly created: boolean }>;
  /** Where that note is or would be made (`ctx.vault.dailyNotePlace`, SDK 1.223). */
  readonly dailyNotePlace?: (date: string) => { readonly path: string; readonly vaultId: string };
  /** Adds an entry to today's note (`ctx.vault.addDayEntry`, SDK 1.296). */
  readonly addDayEntry?: (text: string) => Promise<'written' | 'unsure'>;
  /** The month budget per API key (req-871); absent in specs. */
  readonly budgets?: BudgetService;
  /** req-877 (ADR-0133): the base's one chat-note store, handed to every plugin as `ctx.conversations.chatNotes`. */
  readonly chatNotes: ChatNoteStore;
  /** req-874 (ADR-0133): the base's title service, handed to every plugin as `ctx.conversations.titles`. */
  readonly conversationTitles: ConversationTitles;
  /** req-878 (ADR-0133): the base's responder registry behind `ctx.conversations.registerResponder`; absent in specs. */
  readonly conversationTurns?: Pick<ConversationTurns, 'admit' | 'register' | 'privacy' | 'runDesk' | 'runRemote' | 'cancel' | 'stopOf'>;
  /** Whether one of the owner's chats read something *Private* (ADR-0226); absent: every record counts as a whole. */
  readonly judgeChat?: JudgeChat;
  /** ADR-0149: the project a running turn belongs to, behind `ctx.conversations.turnProject`; absent in specs. */
  /** The settings with the profile of the running turn over them; absent in specs. */
  readonly turnProfiles?: Pick<TurnProfiles, 'get' | 'as' | 'within' | 'mayUse' | 'lost'>;
  readonly turnProject?: Pick<TurnProject, 'runs' | 'activeVaultId' | 'listVaults' | 'listWorkspaces' | 'workspaceId'>;
  /** req-883 (ADR-0133): the conversation tools' registry behind `ctx.tools.register`; absent in specs. */
  readonly conversationTools?: ConversationTools;
  /** ADR-0175: the guides behind `ctx.guides` and `guide_read`; absent in specs. */
  readonly guides?: GuideRegistry;
  /** ADR-0204: what plugins add to Pia, behind `ctx.abilities`; absent in specs. */
  readonly abilities?: Abilities;
  /** ADR-0215: the owner's chats for a page a plugin serves, behind `ctx.chats`; absent in specs. */
  readonly ownerChats?: OwnerChatsDoor;
  /** ADR-0211: the models plugins bring, behind `ctx.models`; absent in specs. */
  readonly modelSources?: ModelSources;
  /** ADR-0208: what Pia remembers, behind `ctx.memory`; absent in specs. */
  readonly memory?: PluginMemory;
  /** The Memory page is to be read anew (`ctx.companion.memoryChanged`); absent in specs. */
  readonly memoryChanged?: () => void;
  /** ADR-0181, ADR-0235: what a model and an agent may have of the owner's skills, behind `ctx.skills`; absent in specs. */
  readonly skills?: PluginSkills;
  /**
   * The external-change announcer, as a lazy closure — plugin vault
   * writes that must reach the tree/index/open tabs go through it (the
   * same round an MCP write uses). Lazy so construction order in app-services.ts
   * stays free; `null` only before the announcer exists (writes still
   * succeed, nothing is announced).
   */
  readonly vaultAnnouncer: () => VaultChangeAnnouncer | null;
  /**
   * Per-plugin activation telemetry (milestones 61 + 62): fired for every
   * discovered main entry that attempts activation, with the wall-clock
   * duration and its 1-based position among the attempted entries (the
   * splash's "Loading plugin X" progress math). Optional; main.ts wires
   * it to the log file and the splash.
   */
  readonly onPluginActivated?: (info: {
    id: string;
    name: string;
    ok: boolean;
    ms: number;
    index: number;
    total: number;
  }) => void;
  readonly log: (message: string, level?: 'info' | 'warn' | 'error') => void;
  /** Shorter limits for a spec; `shared/plugin-lifetime.ts` holds the ones Drey runs with. */
  readonly limits?: { readonly startMs: number; readonly endMs: number };
}

export { assistantVaultOptions } from './plugin-context';

/** `ctx.chats` of a host without the owner's chats (specs). */
const NO_CHATS = new OwnerChatsDoor({ off: () => '', log: () => undefined });

/** `ctx.abilities` of one plugin. */
function pluginAbilities(abilities: Abilities | undefined, pluginId: string, track: (off: () => void) => () => void): PluginAbilities {
  return {
    register: (ability) => (abilities === undefined ? () => undefined : track(abilities.register(pluginId, ability))),
    states: (request) => abilities?.states(request) ?? Promise.resolve([]),
    news: (request) => abilities?.news(request) ?? Promise.resolve([]),
    outcome: (ability, thing, request) => abilities?.outcome(ability, thing, request) ?? Promise.resolve(null),
    press: (press) => abilities?.press(press) ?? Promise.resolve({ kind: 'refused', why: 'gone' }),
    pressedAway: (ask) => abilities?.pressedAway(ask) ?? false,
    thing: (ability, thing) => abilities?.thing(ability, thing) ?? Promise.resolve(null),
    openThing: (ability, thing, windowId) => abilities?.openThing(ability, thing, windowId),
    openers: () => abilities?.openers() ?? [],
    openNamed: (request) => abilities?.openNamed(request) ?? Promise.resolve({ why: 'no plugin is there.' }),
    openChat: (ability, thing, windowId) => abilities?.openChat(pluginId, { ability, id: thing }, windowId) ?? false,
    openDay: (windowId) => abilities?.openDay(windowId) ?? false,
    thingOfTab: (key, vaultId) => abilities?.thingOfTab(key, vaultId) ?? null,
    told: (ability, thing, request) => abilities?.told(ability, thing, request) ?? Promise.resolve(null),
    holdChats: (chats) => (abilities === undefined ? () => undefined : track(abilities.holdChats(pluginId, chats))),
    reachesWorld: () => abilities?.reachesWorld() ?? false,
    onChange: (listener) => (abilities === undefined ? () => undefined : track(abilities.onChange(listener))),
  };
}

const NO_PLACE = { ok: false, why: 'no-place', error: 'this Drey has no memory' } as const;
/** A host without a memory. */
const NO_MEMORY: PluginMemory = {
  standing: async () => null,
  search: async () => [],
  older: async () => ({ replaced: null, near: [] }),
  keep: async () => NO_PLACE,
  forget: async () => NO_PLACE,
  undo: async () => NO_PLACE,
};
/** A host without skills. */
const NO_SKILLS: PluginSkills = { home: () => null, offered: async () => [], read: async () => null, pick: async () => null, has: async () => false, noteForeign: async () => undefined, forAgents: async () => [], forAgent: async () => ({ given: false, withheld: 'unknown' }), registerUsers: () => () => undefined };

export class PluginHost {
  private readonly discovered = new Map<string, DiscoveredPlugin>();
  private readonly catalogs = new Map<string, Catalog>();
  private readonly activated = new Map<string, ActivatedPlugin>();
  private readonly configStore: PluginConfigStore;
  private readonly mainWindowCreatedCallbacks: Array<(win: BrowserWindow) => void> = [];
  private readonly vaultChangeCallbacks: Array<(event: VaultChangeEvent) => void> = [];
  private readonly saveHooks: Array<SaveHook> = [];
  private searchProvider: SectionSearchProvider | null = null;
  private tagStyleSource: (() => TagStyles) | null = null;
  private taskProvider: TaskQueryProvider | null = null;
  private drawingEngine: DrawingEngine | null = null;
  /** req-581: the companion-layers provider (SDK 1.96 `ctx.companion`); null while no plugin offers a companion. */
  private companionProvider: CompanionLayersProvider | null = null;
  /** The plugin it came from. */
  private companionOf: string | null = null;
  private readonly liveSwitch = new LiveSwitch({
    config: () => this.deps.appConfig.get(),
    runs: (id) => (this.ending || !['active', 'disabled'].includes(this.discovered.get(id)?.status ?? '') ? null : this.activated.has(id)),
    turnOn: (id) => this.turnOn(id),
    turnOff: (id) => this.turnOff(id),
    failed: (error) => this.deps.log(`Pia could not be switched: ${String(error)}`, 'error'),
  });
  /** SDK 1.284: what `drey-asset:` serves beside the vaults. */
  readonly shownFolders = new ShownFolders();
  private readonly dialogs = new PluginDialogs(() => this.deps.getMainWindow());
  /** SDK 1.177: the one command runner (the terminal plugin's). */
  private readonly commandRunners = new CommandRunnerSlot((message) => this.deps.log(message, 'warn'));
  /** The start found a plugin it could not read. */
  private unread = false;
  /**
   * The discovery+activation round, assigned synchronously by the first
   * `discoverAndActivate()` call. `activationDone()` hands it to IPC
   * handlers so the renderer — which now loads while activation is still
   * running (milestone 61) — can never observe a half-activated host.
   */
  private activationDonePromise: Promise<void> | null = null;
  /** Drey quits: a plugin whose turn has not come is not started any more. */
  private ending = false;
  /** Plugins Drey went on without while their start still ran: what they started is ended at the quit. */
  private readonly givenUp = new Map<string, ActivatedPlugin>();
  /**
   * The window main.ts last announced (milestone 61): with the window
   * created before activation finishes, a plugin subscribing via
   * `ctx.app.onMainWindowCreated` during a LATE activate() would
   * otherwise never hear about the window that already exists.
   */
  private currentMainWindow: BrowserWindow | null = null;

  /**
   * Public registration facades — what `MainPluginContext` exposes to a
   * plugin and what the base adapters (and `NoteManager`, via the host
   * satisfying `NoteSaveHooks`) use from the outside.
   */
  readonly save: { onNoteSaved(hook: SaveHook): Unsubscribe };

  readonly search: {
    registerSectionSearch(provider: SectionSearchProvider, pluginId?: string): Unsubscribe;
    sectionSearchProvider(): SectionSearchProvider | null;
    registerTagStyles(styles: () => TagStyles, pluginId?: string): Unsubscribe;
    /** How tags look; nothing configured while no plugin says. */
    tagStyles(): TagStyles;
    notifyChanged(): void;
  };

  readonly tasks: { registerTaskQuery(provider: TaskQueryProvider, pluginId?: string): Unsubscribe };

  /**
   * req-581 (SDK 1.96): the companion-layers seam. The plugin that holds the companion registers
   * one provider; a plugin that runs a conversation reads it and builds its turns on the layers.
   * One provider at a time; a second one is refused, as on the section-search seam.
   */
  readonly companion: {
    registerLayers(provider: CompanionLayersProvider, pluginId?: string): Unsubscribe;
    layersProvider(): CompanionLayersProvider | null;
    /** req-581: the files the assistant's tools may not change while a companion is offered. */
    readOnlyPaths(): readonly string[];
  };

  /** The shared index round behind `ctx.vault.sweepNotes` (D-161): one per host, so plugins share it. */
  private readonly noteSweeper: NoteSweeper;

  constructor(private readonly deps: PluginHostDeps) {
    this.noteSweeper = new NoteSweeper(
      {
        searchableStats: (vaultId) => perfTrace.trace('sweeper', 'searchableStats', () => deps.vaultManager.searchableStats(vaultId)),
        readNoteText: (path, vaultId) => perfTrace.trace('sweeper', 'read', () => deps.vaultManager.readNoteText(path, vaultId)),
      },
      (message) => deps.log(message, 'warn'),
    );
    this.configStore = new PluginConfigStore(deps.userRoot);
    this.save = {
      onNoteSaved: (hook) => {
        this.saveHooks.push(hook);
        return () => removeItem(this.saveHooks, hook);
      },
    };
    this.companion = {
      registerLayers: (provider, pluginId) => {
        if (this.companionProvider !== null) {
          return this.refuseSecondProvider('companion layers', pluginId);
        }
        this.companionProvider = provider;
        this.companionOf = pluginId ?? null;
        return () => {
          if (this.companionProvider === provider) {
            this.companionProvider = null;
            this.companionOf = null;
          }
        };
      },
      layersProvider: () => this.companionProvider,
      readOnlyPaths: () => this.companionProvider?.readOnlyPaths() ?? [],
    };
    this.search = {
      registerSectionSearch: (provider, pluginId) => {
        if (this.searchProvider !== null) {
          return this.refuseSecondProvider('section search', pluginId);
        }
        this.searchProvider = provider;
        // The provider set changed: base surfaces re-pull the vocabulary.
        this.emitSearchChanged();
        return () => {
          if (this.searchProvider === provider) {
            this.searchProvider = null;
            this.emitSearchChanged();
          }
        };
      },
      // The seam's read side (SDK 1.21): same getter the tasks seam has.
      sectionSearchProvider: () => this.searchProvider,
      registerTagStyles: (styles, pluginId) => {
        if (this.tagStyleSource !== null) {
          return this.refuseSecondProvider('tag styles', pluginId);
        }
        this.tagStyleSource = styles;
        this.emitSearchChanged();
        return () => {
          if (this.tagStyleSource === styles) {
            this.tagStyleSource = null;
            this.emitSearchChanged();
          }
        };
      },
      tagStyles: () => (this.tagStyleSource ?? this.searchProvider?.styles?.bind(this.searchProvider))?.() ?? { prefixes: [] },
      notifyChanged: () => this.emitSearchChanged(),
    };
    this.tasks = {
      registerTaskQuery: (provider, pluginId) => {
        if (this.taskProvider !== null) {
          return this.refuseSecondProvider('task query', pluginId);
        }
        this.taskProvider = provider;
        return () => {
          if (this.taskProvider === provider) {
            this.taskProvider = null;
          }
        };
      },
    };
  }

  /** One plugin answers a query seam: a second provider is refused, so the first is never replaced unseen. */
  private refuseSecondProvider(seam: string, pluginId = 'unnamed'): Unsubscribe {
    this.deps.log(`plugin "${pluginId}": its ${seam} provider was refused, another one is registered`, 'warn');
    return () => undefined;
  }

  /**
   * Pushes `search:changed` to the main window (base renderer surfaces
   * re-pull vocabulary + prefix styles). A no-op before the window exists
   * — the renderer pulls once on boot anyway.
   */
  private emitSearchChanged(): void {
    this.deps.getMainWindow()?.webContents.send(IPC_CHANNELS.searchChanged);
  }

  /**
   * Resolves once `discoverAndActivate()` has finished. Handlers that
   * expose plugin-owned state to the renderer (`plugins:list`,
   * `plugin:invoke`, `search:vocabulary`, `vault:refresh`) await this so
   * the window-first startup order (milestone 61) cannot serve an empty
   * plugin list or drop a boot refresh round onto unregistered hooks.
   */
  async activationDone(): Promise<void> {
    if (this.activationDonePromise !== null) {
      await this.activationDonePromise;
    }
    await this.liveSwitch.settled();
  }

  /** Scans the roots, then imports + activates every main entry that may load. */
  async discoverAndActivate(): Promise<void> {
    // Assigned synchronously: main.ts calls this before creating the
    // window, so every gated IPC handler finds the promise in place.
    if (this.activationDonePromise === null) {
      this.activationDonePromise = this.runDiscoveryAndActivation();
      // A switch pressed while the plugins started counts as soon as they are up.
      const follow = (): void => void this.activationDonePromise?.then(() => this.liveSwitch.look(), () => undefined);
      this.deps.appConfig.onChange?.(follow);
      follow();
    }
    await this.activationDonePromise;
  }

  private async runDiscoveryAndActivation(): Promise<void> {
    if (this.deps.ownsUserData) {
      await settleExchanges(this.deps.userRoot, (message) => this.deps.log(message, 'warn'));
    }
    this.unread = false;
    const found = await this.pluginsOnDisk((message) => this.deps.log(message, 'info'), () => (this.unread = true));
    const standIns = app.isPackaged ? standInsOf(this.deps.extraRoot, found) : null;
    if (standIns !== null) {
      developmentStandIns.add(standIns);
    }
    this.discovered.clear();
    const areas = new TextAreas([shipped(found), installed(found.filter((plugin) => plugin.status === 'active'))]);
    for (const plugin of found) {
      this.discovered.set(plugin.manifest.id, plugin);
      if (plugin.status === 'active') await this.loadCatalog(plugin, areas);
    }

    for (const part of this.deps.baseParts ?? []) {
      await this.activate({ manifest: part.manifest, rootDir: '', builtin: true, development: false, replacesBuiltin: false, status: 'active' }, part.module);
    }

    const attempted: DiscoveredPlugin[] = [];
    for (const plugin of found) {
      if (this.discovered.get(plugin.manifest.id)?.status !== 'active' || plugin.manifest.main === undefined) {
        continue;
      }
      attempted.push(plugin);
    }
    for (const [index, plugin] of attempted.entries()) {
      if (this.ending) {
        return;
      }
      const started = performance.now();
      const ok = await this.activate(plugin);
      this.deps.onPluginActivated?.({
        id: plugin.manifest.id,
        name: plugin.manifest.name,
        ok,
        ms: performance.now() - started,
        index: index + 1,
        total: attempted.length,
      });
    }
  }

  private pluginsOnDisk(log: (message: string) => void, onSkipped: () => void = () => undefined): Promise<DiscoveredPlugin[]> {
    return discoverPlugins({
      builtinRoot: this.deps.builtinRoot,
      userRoot: this.deps.userRoot,
      extraRoot: this.deps.extraRoot,
      pluginsConfig: this.deps.appConfig.get().plugins,
      dreyVersion: app.getVersion(),
      log,
      onSkipped,
    });
  }

  /** The manifests of the installed plugins as they lie on the disk now. */
  async installedManifests(): Promise<readonly PluginManifest[]> {
    return installed(await this.pluginsOnDisk(() => undefined));
  }

  /** The name of every plugin there is, those Drey ships included, by its id. */
  async pluginNames(): Promise<ReadonlyMap<string, string>> {
    return new Map((await this.pluginsOnDisk(() => undefined)).map(({ manifest: { id, name } }) => [id, name]));
  }

  /** The names of the installed plugins that run on this Drey and would not run on one with another SDK. */
  async pluginsStoppedBy(sdk: HostVersions['sdk']): Promise<string[]> {
    const now = hostVersions(app.getVersion());
    return pluginsStoppedBy(await this.installedManifests(), now, { ...now, sdk });
  }

  /**
   * Why the texts of the package in `rootDir` cannot join the plugins on the disk, as a sentence for the user, or null.
   * It looks at the disk, so a plugin installed since the start counts, and one that was switched off too.
   */
  async textRefusal(rootDir: string, manifest: PluginManifest): Promise<string | null> {
    const others = (await this.pluginsOnDisk(() => undefined)).filter((plugin) => plugin.manifest.id !== manifest.id);
    const areas = new TextAreas([shipped(others), installed(others), [manifest]]);
    return readPluginCatalog(rootDir, manifest, areas).then(
      () => null,
      (error: unknown) => (error instanceof Error ? error.message : String(error)),
    );
  }

  private async loadCatalog(plugin: DiscoveredPlugin, areas: TextAreas): Promise<void> {
    const id = plugin.manifest.id;
    try {
      const messages = await readPluginCatalog(plugin.rootDir, plugin.manifest, areas);
      if (messages === undefined) return;
      i18n.registerCatalog(id, messages);
      this.catalogs.set(id, messages);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.discovered.set(id, { ...plugin, status: 'failed', error: reason });
      this.deps.log('plugin ' + id + ' catalog failed: ' + reason, 'error');
    }
  }

  /** Drey quits: from here on no tool of a model or of an MCP client changes anything. */
  get closing(): boolean {
    return this.ending;
  }

  /** After the activation: every plugin that is switched on has started. Not so when one failed, needs a newer Drey, could not be read or was not reached before the quit. */
  get allUp(): boolean {
    return !this.ending && !this.unread && [...this.discovered.values()].every(({ status }) => status === 'active' || status === 'disabled');
  }

  /** Whose part of Drey Service this file is. */
  pluginOfPart(entry: string): PluginOfPart {
    const { builtinRoot, userRoot, extraRoot } = this.deps;
    return pluginOfPart(entry, {
      roots: [builtinRoot, userRoot, extraRoot ?? ''].filter((root) => root !== ''),
      plugin: (id) => {
        const plugin = this.discovered.get(id);
        return plugin === undefined ? null : { name: plugin.manifest.name, off: plugin.status === 'disabled' };
      },
      unread: this.unread,
    });
  }

  /** The discovery report for the renderer (Settings → Plugins + the loader). */
  listForRenderer(): PluginListing[] {
    return [...this.discovered.values()].map((plugin) => ({
      id: plugin.manifest.id,
      name: plugin.manifest.name,
      version: plugin.manifest.version,
      ...(plugin.manifest.description !== undefined ? { description: plugin.manifest.description } : {}),
      ...(plugin.manifest.author !== undefined ? { author: plugin.manifest.author } : {}),
      status: plugin.status,
      ...(plugin.error !== undefined ? { error: plugin.error } : {}),
      manifest: plugin.manifest,
      ...(plugin.manifest.renderer !== undefined && plugin.status === 'active'
        ? { rendererUrl: `plugin://${plugin.manifest.id}/${plugin.manifest.renderer}` }
        : {}),
      ...(plugin.manifest.css !== undefined ? { css: [...plugin.manifest.css] } : {}),
      builtin: plugin.builtin,
      ...(plugin.development ? { development: { folder: plugin.rootDir, replacesBuiltin: plugin.replacesBuiltin } } : {}),
      ...(this.catalogs.has(plugin.manifest.id) ? { messages: this.catalogs.get(plugin.manifest.id) } : {}),
    }));
  }

  /** The folders with the skills that running plugins bring. */
  skillFolders(): { readonly plugin: string; readonly title: string; readonly folder: string }[] {
    return [...this.discovered.values()].filter(({ status }) => status === 'active').map(({ manifest, rootDir }) => ({ plugin: manifest.id, title: manifest.name, folder: path.join(rootDir, 'skills') })).filter(({ folder }) => existsSync(folder));
  }

  /** The plugins that add something to Pia, as the rights of a profile name them. */
  pluginsOfPia(): { readonly id: string; readonly name: string; readonly description: string }[] {
    const { abilities, conversationTools } = this.deps;
    return [...this.discovered.values()]
      .map(({ manifest }) => manifest)
      .filter(({ id }) => this.companionOf === id || abilities?.isOf(id) === true || conversationTools?.isOf(id) === true)
      .map(({ id, name, description }) => ({ id, name, description: description ?? '' }));
  }

  /** Absolute root dir for a plugin id, or null — the `plugin://` handler resolves through this. */
  rendererRootFor(pluginId: string): string | null {
    if (!pluginIdPattern.test(pluginId)) {
      return null;
    }
    const plugin = this.discovered.get(pluginId);
    return plugin === undefined ? null : plugin.rootDir;
  }

  /**
   * Discovery lookup for the installer: whether Drey ships a plugin of this
   * id, and the root dir of the discovered one, or null. A shipped id stays
   * shipped while a development folder stands in for it, so an install under
   * it is refused and its settings folder is never taken for a package.
   */
  pluginById(pluginId: string): { builtin: boolean; rootDir: string } | null {
    const plugin = this.discovered.get(pluginId);
    return plugin === undefined ? null : { builtin: plugin.builtin || plugin.replacesBuiltin, rootDir: plugin.rootDir };
  }

  /** Routes one `plugin:invoke` request. Unknown plugin/method rejects. */
  async handleInvoke(payload: PluginIpcInvokePayload, windowId: number): Promise<unknown> {
    if (!pluginIdPattern.test(payload.pluginId)) {
      throw new Error(`invalid plugin id`);
    }
    // Host-reserved methods (`drey.*`): plugin config + the LLM facade.
    // A plugin cannot register these names — the prefix is rejected in
    // `ctx.ipc.handle` — so the namespace stays closed.
    if (payload.method.startsWith('drey.')) {
      return this.handleInternal(payload, windowId);
    }
    const plugin = this.activated.get(payload.pluginId);
    if (plugin === undefined) {
      throw new Error(`plugin "${payload.pluginId}" has no active main entry`);
    }
    const handler = plugin.methods.get(payload.method);
    if (handler === undefined) {
      throw new Error(`plugin "${payload.pluginId}" does not handle "${payload.method}"`);
    }
    return handler(payload.payload, windowId);
  }

  /** The host-reserved `drey.*` method dispatch (config + LLM facade). */
  private async handleInternal({ pluginId, method, payload }: PluginIpcInvokePayload, windowId: number): Promise<unknown> {
    const shape = (payload ?? {}) as Record<string, unknown>;
    switch (method) {
      case 'drey.config.get':
        return this.configStore.get(pluginId, String(shape['key'] ?? ''), `window ${windowId}`);
      case 'drey.config.set':
        await this.configStore.set(pluginId, String(shape['key'] ?? ''), shape['value'], `window ${windowId}`);
        return undefined;
      case 'drey.llm.listModels': {
        // Model-picker data for the ACTIVE provider (ADR-0047): label +
        // listing capability from the static preset, the list itself from
        // the router (saved config — no override). Never rejects; a failed
        // listing lands in `error` so the picker can fall back to
        // hand-entry.
        const llmConfig = this.deps.appConfig.get().llm;
        const preset = PROVIDER_PRESETS[llmConfig.provider];
        let models: string[] = [];
        let error: string | null = null;
        try {
          models = await this.deps.llm.listModels();
        } catch (err) {
          error = err instanceof Error ? err.message : String(err);
        }
        // While a plugin's model is chosen, the provider's own is the way back, listed or not.
        const own = llmConfig.pluginModel == null ? null : llmConfig.model;
        if (own !== null && own !== '' && !models.includes(own)) {
          models = [...models, own];
        }
        return {
          providerLabel: preset.label,
          modelListing: preset.capabilities.modelListing,
          models,
          error,
          pluginModels: this.deps.modelSources?.rows(llmConfig.pluginModel) ?? [],
        } satisfies LlmModelListing;
      }
      case 'drey.llm.chooseModel': {
        const { model } = shape;
        if (model !== null && (typeof model !== 'string' || model.trim() === '')) {
          throw new Error('a model is its id, or null for none');
        }
        const named = model === null ? null : pluginModelOf(model);
        const pluginModel = named === null ? null : (this.deps.modelSources?.pickOf(named) ?? null);
        if (named !== null && pluginModel === null) {
          throw new Error(i18n.t('conversation.model.plugin_gone', { name: named.model }));
        }
        // In one step, so that two changes of the settings at the same time both stay.
        this.deps.appConfig.patch({ llm: { ...this.deps.appConfig.get().llm, ...(pluginModel === null ? { model } : {}), pluginModel } });
        return undefined;
      }
      case 'drey.usage.addSpend': {
        const { key, ref, at, costUsd } = shape;
        if (this.deps.budgets !== undefined && (key === null || typeof key === 'string') && typeof ref === 'string' && typeof at === 'string' && typeof costUsd === 'number') {
          await this.deps.budgets.addSpend({ key, ref, at, costUsd });
        }
        return null;
      }
      case 'drey.llm.capabilities':
        // The active provider's capability descriptor — a plugin gates its
        // UI on it (e.g. the image-attach chip) instead of hardcoding
        // provider ids.
        return this.deps.llm.capabilities();
      case 'drey.abilities.reachesWorld':
        return this.deps.abilities?.reachesWorld() ?? false;
      case 'drey.vault.saveAsset': {
        // Binary staging for a plugin (composer image paste/drop): same
        // `attachments/`-beside-the-note convention as the editor's
        // own paste. Bytes arrive structured-cloned (a Uint8Array).
        const bytes = shape['bytes'];
        if (!(bytes instanceof Uint8Array)) {
          throw new Error('saveAsset expects image bytes (Uint8Array)');
        }
        const ext = typeof shape['ext'] === 'string' ? shape['ext'] : '';
        const noteRelPath = typeof shape['noteRelPath'] === 'string' ? shape['noteRelPath'] : '';
        const vaultId = typeof shape['vaultId'] === 'string' ? shape['vaultId'] : undefined;
        const name = typeof shape['name'] === 'string' ? shape['name'] : undefined;
        return this.deps.vaultManager.saveAsset(bytes, ext, noteRelPath, vaultId, name);
      }
      case 'drey.search.sectionsPage': {
        // SDK 1.132 (D-163): one page of snippets; a provider without
        // `searchPage` is paged here from its whole result.
        const provider = this.searchProvider;
        if (provider === null) {
          throw new Error('no section-search provider is registered');
        }
        const query = this.parseSearchQuery(shape['query']);
        const scope = this.parseSearchScope(shape['scope']);
        const page = parseSectionPageRequest(shape['page']);
        if (provider.searchPage !== undefined) {
          return provider.searchPage(query, scope, page);
        }
        const manager = this.deps.vaultManager;
        return pageWholeResult(await provider.search(query, scope), page, (vaultId) => manager.chatsDirOf(vaultId));
      }
      default:
        throw new Error(`unknown host method "${method}"`);
    }
  }

  /**
   * Shapes the serialized query of `drey.search.sectionsPage`. `match` (SDK
   * 1.9) is shaped defensively like tags/text: unknown fields keep the
   * historical substring behavior.
   */
  private parseSearchQuery(raw: unknown): TagSearchQuery {
    const query = (raw ?? {}) as { tags?: string[]; text?: string; match?: TextMatchOptions };
    const match = query.match;
    return {
      tags: Array.isArray(query.tags) ? query.tags : [],
      text: typeof query.text === 'string' ? query.text : '',
      ...(match !== null && typeof match === 'object'
        ? {
            match: {
              ...(match.caseSensitive === true ? { caseSensitive: true } : {}),
              ...(match.wholeWord === true ? { wholeWord: true } : {}),
              ...(match.regex === true ? { regex: true } : {}),
              ...(match.forms === true ? { forms: true } : {}),
            },
          }
        : {}),
    };
  }

  /** Validates the serialized `SectionSearchScope` of `drey.search.sectionsPage`. */
  private parseSearchScope(raw: unknown): SectionSearchScope | undefined {
    if (raw === undefined || raw === null) {
      return undefined;
    }
    const shape = raw as Record<string, unknown>;
    if (shape['kind'] === 'all') {
      return { kind: 'all' };
    }
    if (shape['kind'] === 'vault' && typeof shape['vaultId'] === 'string') {
      return { kind: 'vault', vaultId: shape['vaultId'] };
    }
    const ids = shape['vaultIds'];
    if (shape['kind'] === 'vaults' && Array.isArray(ids) && ids.every((id): id is string => typeof id === 'string')) {
      return { kind: 'vaults', vaultIds: ids };
    }
    throw new Error('invalid search scope');
  }

  /** Pushes one plugin event to the renderer's single fan-out channel. */
  emitEvent(pluginId: string, event: string, data?: unknown): void {
    const payload: PluginIpcEventPayload = { pluginId, event, data };
    this.deps.getMainWindow()?.webContents.send(PLUGIN_IPC_CHANNELS.pluginEvent, payload);
  }

  /**
   * Main.ts notifies on window creation. With the window-first startup
   * order (milestone 61) this can fire while activation is still
   * running — the window is also remembered so a plugin activating later
   * gets it replayed by its `ctx.app.onMainWindowCreated` subscription.
   */
  notifyMainWindowCreated(win: BrowserWindow): void {
    this.currentMainWindow = win;
    for (const cb of this.mainWindowCreatedCallbacks) {
      this.runGuarded(() => cb(win), 'onMainWindowCreated');
    }
  }

  /** Stage-2 seam: the note save pipeline fires this after writing a note. */
  async emitNoteSaved(event: Parameters<SaveHook>[0]): Promise<SaveHookResult[]> {
    if (event.applyingAction) {
      return []; // The save applies a confirmed rewrite — hooks must not re-fire (recursion).
    }
    const results: SaveHookResult[] = [];
    for (const hook of [...this.saveHooks]) {
      try {
        const result = await hook(event);
        if (result !== undefined) {
          results.push(result);
        }
      } catch (error) {
        this.deps.log(`plugin save hook failed: ${String(error)}`, 'error');
      }
    }
    return results;
  }

  /** Stage-2 seam: vault lifecycle (open/refresh/write/delete/rename) fan-out. */
  emitVaultChange(event: VaultChangeEvent): void {
    perfTrace.span('host', `vaultChange ${event.kind}`)();
    const gone = event.kind === 'delete' ? event.path : event.kind === 'rename' ? event.from?.path : undefined;
    if (gone !== undefined) {
      this.deps.webTabs?.chatOver(gone);
    }
    for (const cb of [...this.vaultChangeCallbacks]) {
      this.runGuarded(() => cb(event), 'onVaultChanged');
    }
  }

  /** What MCP's `vault_search` reads; null = the tool degrades with a clear error. */
  getSectionSearchProvider(): SectionSearchProvider | null {
    return this.searchProvider;
  }

  /** What the assistant's `tasks_list` tool and MCP `tasks_list` read; null = degrade. */
  getTaskQueryProvider(): TaskQueryProvider | null {
    return this.taskProvider;
  }

  /** Who makes and draws draw.io drawings (SDK 1.253); null = the vault tools offer none. */
  getDrawingEngine(): DrawingEngine | null {
    return this.drawingEngine;
  }

  private registerDrawingEngine(engine: DrawingEngine, pluginId: string): Unsubscribe {
    if (this.drawingEngine !== null) {
      return this.refuseSecondProvider('drawing', pluginId);
    }
    this.drawingEngine = engine;
    return () => {
      if (this.drawingEngine === engine) {
        this.drawingEngine = null;
      }
    };
  }

  /** What of the plugins would end with Drey now, a sentence each (SDK 1.238). */
  async quitEndings(): Promise<readonly string[]> {
    const said: string[] = [];
    for (const [id, plugin] of this.activated) {
      for (const ends of [...plugin.quitEndings]) {
        const text = await ends().catch((error: unknown) => {
          this.deps.log(`plugin "${id}": what ends with Drey is not known: ${error instanceof Error ? error.message : String(error)}`, 'warn');
          return null;
        });
        said.push(...(text === null || text === '' ? [] : [text]));
      }
    }
    return said;
  }

  /**
   * The plugins' quit guards (SDK 1.53), one after another: false as soon as
   * one cancels the close. A guard that throws is logged and lets it go on.
   */
  async runQuitGuards(): Promise<boolean> {
    for (const [id, plugin] of this.activated) {
      for (const guard of [...plugin.quitGuards]) {
        try {
          if (!(await guard())) {
            return false;
          }
        } catch (error) {
          this.deps.log(`plugin "${id}": quit guard failed: ${error instanceof Error ? error.message : String(error)}`, 'warn');
        }
      }
    }
    return true;
  }

  /**
   * The owner clicked a notification of Drey Service: the plugin whose part gave it opens what it names, once every
   * plugin has started. Call it after `discoverAndActivate`. What nobody here takes is dropped, and the log says so
   * without the word, which may be a title.
   */
  async openRequested({ part, open }: ServiceOpenTarget): Promise<void> {
    await this.activationDone();
    const callbacks = [...this.activated.values()].find(({ serviceParts }) => serviceParts.has(part))?.openRequestCallbacks ?? [];
    if (callbacks.length === 0) {
      this.deps.log(`no plugin opens what a notification of the part "${part}" names`, 'warn');
    }
    for (const callback of [...callbacks]) {
      this.runGuarded(() => callback(open), 'onOpenRequest');
    }
  }

  runWillQuitHooks(): void {
    for (const plugin of this.activated.values()) {
      for (const cb of plugin.willQuitCallbacks) {
        this.runGuarded(cb, 'onWillQuit');
      }
    }
  }

  /**
   * The end of every plugin, all at the same time, in the order the window keeps too: what it registered is taken
   * back, then its `deactivate` runs. The tools change nothing from here on, and what guards the files against them
   * goes last. Waits at most `PLUGIN_END_LIMIT_MS`.
   */
  async deactivateAll(): Promise<void> {
    this.ending = true;
    const ending = [...this.activated, ...this.givenUp];
    this.activated.clear();
    this.givenUp.clear();
    const late = await endInTime(
      new Map(ending.map(([id, plugin]) => [id, () => (plugin.registrations.end(), this.runDeactivate(plugin))])),
      this.deps.limits?.endMs ?? PLUGIN_END_LIMIT_MS,
    );
    for (const [, plugin] of ending) this.dropGuards(plugin);
    if (late.length > 0) {
      this.deps.log(`the end of these plugins was not waited for any longer: ${late.join(', ')}`, 'warn');
    }
    for (const id of this.catalogs.keys()) i18n.unregisterCatalog(id);
    this.catalogs.clear();
  }

  // -- activation ----------------------------------------------------------

  /** `part`: the code of a part of the base, which has no file of its own and is no row of `discovered`. */
  private async activate(discovered: DiscoveredPlugin, part?: PluginMainModule): Promise<boolean> {
    const id = discovered.manifest.id;
    const registrations = (): PluginRegistrations =>
      new PluginRegistrations(
        (letGo) => this.runGuarded(letGo, 'disposable'),
        () => this.deps.log(`plugin "${id}" registered something after its end; it was taken back`, 'warn'),
      );
    const plugin: ActivatedPlugin = {
      discovered,
      methods: new Map(),
      registrations: registrations(),
      guards: registrations(),
      willQuitCallbacks: [],
      quitGuards: [],
      quitEndings: [],
      serviceParts: new Set(),
      openRequestCallbacks: [],
      module: null,
      ended: false,
    };
    this.activated.set(id, plugin);

    try {
      await startInTime(() => this.start(plugin, part), this.deps.limits?.startMs ?? PLUGIN_START_LIMIT_MS, (error) => void this.startedTooLate(plugin, error));
      this.deps.log(`plugin "${id}" activated (main)`, 'info');
      return true;
    } catch (error) {
      this.activated.delete(id);
      if (error instanceof StartTooLongError) this.givenUp.set(id, plugin);
      i18n.unregisterCatalog(id);
      this.catalogs.delete(id);
      // What it registered before it failed leaves with it, as on deactivation: a quarantined
      // plugin keeps no hook, provider or listener (req-581: none of it keeps a companion offered).
      this.takeBack(plugin);
      if (part === undefined) {
        this.discovered.set(id, {
          ...discovered,
          status: 'failed',
          error: String(error instanceof Error ? error.message : error),
        });
      }
      this.deps.log(`plugin "${id}" failed to activate: ${String(error)}`, 'error');
      return false;
    }
  }

  /** Its answers end first and are written as stopped ones; then all it registered goes, as at the quit. */
  private async turnOff(id: string): Promise<void> {
    const plugin = this.activated.get(id);
    if (plugin === undefined) {
      return;
    }
    const stopped = async (): Promise<void> => this.deps.conversationTurns?.stopOf(id);
    const late = await endInTime(new Map([[id, stopped]]), this.deps.limits?.endMs ?? PLUGIN_END_LIMIT_MS);
    this.activated.delete(id);
    plugin.registrations.end();
    const hanging = await endInTime(new Map([[id, () => this.runDeactivate(plugin)]]), this.deps.limits?.endMs ?? PLUGIN_END_LIMIT_MS);
    this.dropGuards(plugin);
    this.discovered.set(id, { ...plugin.discovered, status: 'disabled' });
    this.deps.log(`plugin "${id}" switched off${late.length + hanging.length === 0 ? '' : '; its end was not waited for any longer'}`, 'info');
  }

  private async turnOn(id: string): Promise<void> {
    const off = this.discovered.get(id);
    if (off === undefined) {
      return;
    }
    const plugin: DiscoveredPlugin = { ...off, status: 'active' };
    this.discovered.set(id, plugin);
    if (!this.catalogs.has(id)) {
      const all = [...this.discovered.values()];
      await this.loadCatalog(plugin, new TextAreas([shipped(all), installed(all.filter(({ status }) => status === 'active'))]));
    }
    if (this.discovered.get(id)?.status === 'active') {
      await this.activate(plugin);
    }
  }

  /** Loads the main part and runs its `activate`, unless its time was over before the code was there. */
  private async start(plugin: ActivatedPlugin, part?: PluginMainModule): Promise<void> {
    if (part !== undefined) {
      plugin.module = part;
      await part.activate(this.buildContext(plugin));
      return;
    }
    const { manifest, rootDir } = plugin.discovered;
    const entryPath = path.join(rootDir, manifest.main!);
    // `import()` of a CJS file: Node's interop puts `module.exports` under
    // `default`, and tsc's `export default x` puts `x` under
    // `exports.default` — so the plugin module is two `default`s deep for
    // a CJS entry, one deep for a true ESM one.
    const imported: unknown = await import(pathToFileURL(entryPath).toString());
    const module = unwrapDefault(unwrapDefault(imported));
    if (module === null || typeof module !== 'object' || typeof (module as { activate?: unknown }).activate !== 'function') {
      throw new Error('main entry has no default-exported activate()');
    }
    if (plugin.registrations.ended) {
      return;
    }
    plugin.module = module as PluginMainModule;
    await plugin.module.activate(this.buildContext(plugin));
  }

  /** The start of a plugin Drey went on without came to its end after all: it is ended, so nothing of it runs half. */
  private async startedTooLate(plugin: ActivatedPlugin, error?: unknown): Promise<void> {
    const id = plugin.discovered.manifest.id;
    this.deps.log(`plugin "${id}" ended its start too late${error === undefined ? '' : ` (${String(error)})`}; it stays off until the next start`, 'warn');
    this.givenUp.delete(id);
    await this.runDeactivate(plugin);
  }

  /** Takes back all a plugin registered, what it holds by its id included. */
  private takeBack(plugin: ActivatedPlugin): void {
    plugin.registrations.end();
    this.dropGuards(plugin);
  }

  private dropGuards(plugin: ActivatedPlugin): void {
    const id = plugin.discovered.manifest.id;
    plugin.guards.end();
    // An ended plugin manages no vault anymore (SDK 1.32).
    this.deps.managedVaults.clearPlugin(id);
    this.deps.documentRoutes.clearPlugin(id);
  }

  private async runDeactivate(plugin: ActivatedPlugin): Promise<void> {
    if (plugin.ended) {
      return;
    }
    plugin.ended = true;
    try {
      await plugin.module?.deactivate?.();
    } catch (error) {
      this.deps.log(`plugin "${plugin.discovered.manifest.id}" deactivate failed: ${String(error)}`, 'error');
    }
  }

  /**
   * One plugin's `MainPluginContext`. `vault` and `llm` are built in
   * `plugin-context.ts`; the rest is a view on this host's registries.
   */
  private buildContext(plugin: ActivatedPlugin): MainPluginContext {
    const id = plugin.discovered.manifest.id;
    const track = (letGo: Unsubscribe): Unsubscribe => plugin.registrations.track(letGo);

    return {
      pluginId: id,
      manifest: plugin.discovered.manifest,
      plugins: this.deps.pluginsFor(plugin.discovered.manifest.name),
      files: {
        show: (folder) => {
          const shown = this.shownFolders.show(folder);
          return { address: shown.address, end: track(shown.end) };
        },
        moveToBin: (file) => moveFileToBin(file, (path) => shell.trashItem(path)),
      },
      app: this.buildAppContext(plugin, track),
      vault: this.buildVault(plugin, track),
      appConfig: {
        get: (as) => mainSettingsOf(as === undefined ? (this.deps.turnProfiles ?? this.deps.appConfig).get() : (this.deps.turnProfiles?.as(as) ?? this.deps.appConfig.get()), this.deps.packagedServers?.()),
        onChange: (cb) => track(this.deps.appConfig.onChange((config) => cb(mainSettingsOf(config, this.deps.packagedServers?.())))),
      },
      config: {
        get: <T>(key: string) => this.configStore.get<T>(id, key),
        set: <T>(key: string, value: T) => this.configStore.set(id, key, value),
      },
      save: {
        onNoteSaved: (hook) => track(this.save.onNoteSaved(hook)),
      },
      search: {
        registerSectionSearch: (provider) => track(this.search.registerSectionSearch(provider, id)),
        notifyChanged: () => this.search.notifyChanged(),
        queryProvider: () => this.searchProvider,
        registerTagStyles: (styles) => track(this.search.registerTagStyles(styles, id)),
      },
      tasks: {
        registerTaskQuery: (provider) => track(this.tasks.registerTaskQuery(provider, id)),
        queryProvider: () => this.taskProvider,
      },
      llm: buildLlmContext(this.deps, this.companion, () => this.ending),
      // SDK 1.194: the repository tools over the repositories the read point releases, for a turn a plugin runs itself.
      repoTools: releasedRepoTools(this.deps.repoTools, (model) => this.deps.readPoint.readsPrivate(model), id),
      // SDK 1.213: the plugin's part of Drey Service; it leaves this Drey with the plugin.
      service: {
        register: (part) => {
          const { link, end } = this.deps.dreyService.register(part, id);
          plugin.serviceParts.add(part.id);
          track(end);
          return link;
        },
      },
      usage: { addSpend: (report) => this.deps.budgets?.addSpend(report).catch(() => undefined) ?? Promise.resolve() },
      // req-877 (SDK 1.153): the base's conversation stores.
      // req-874 (SDK 1.154): the title service after a conversation's first exchange.
      // req-878 (SDK 1.160): a responder's turn, unregistered with the plugin.
      conversations: {
        // Review of D-312: the base's store for the default responder's plugin only; every other plugin's refuses.
        chatNotes: chatNotesFor(id, this.deps.chatNotes),
        titles: this.deps.conversationTitles,
        turnProject: () => {
          const { turnProject } = this.deps;
          return turnProject?.runs() === true ? { vaults: turnProject.listVaults(), workspaces: turnProject.listWorkspaces() } : null;
        },
        mayUse: (pluginId) => this.deps.turnProfiles?.mayUse(pluginId) ?? true,
        withProfile: (as, work) => this.deps.turnProfiles?.within(as, work) ?? work(),
        registerResponder: (responder) => {
          if (this.deps.conversationTurns === undefined) {
            return () => undefined;
          }
          // D-312: registered under the plugin, which alone (with the base and its `guests`) writes into its conversations.
          return track(this.deps.conversationTurns.register(responder, id));
        },
        runRemote: (responderId, turn, sink) => this.deps.conversationTurns?.runRemote(responderId, turn, sink, id) ?? Promise.resolve({ text: '', error: 'this Drey runs no turns' }),
        admitFiles: async (files, signal) => this.deps.conversationTurns?.admit(files.map(({ path }) => ({ kind: 'file' as const, path })), signal === undefined ? {} : { signal }) ?? { admitted: [], refused: files.map(({ path }) => ({ path, reason: 'no-vault' as const })) },
        runOwn: (responderId, turn, sink) => this.deps.conversationTurns?.runDesk(responderId, turn, sink, id) ?? Promise.resolve({ text: '', error: 'this Drey runs no turns' }),
        stopRemote: (turnId) => void this.deps.conversationTurns?.cancel(turnId),
        // SDK 1.199 (D-293): whether a chat of this plugin's target has read *Private* content.
        registerTargetPrivacy: (targetId, answer) => (this.deps.conversationTurns === undefined ? () => undefined : track(this.deps.conversationTurns.privacy.register(targetId, answer))),
      },
      ipc: {
        handle: (method, fn) => {
          if (method.startsWith('drey.')) {
            throw new Error('the "drey." method prefix is reserved by the host');
          }
          if (plugin.methods.has(method)) {
            refuseTaken((message) => this.deps.log(message, 'warn'), `plugin "${id}" method`, method);
            return;
          }
          plugin.methods.set(method, fn);
        },
        emit: (event, data) => this.emitEvent(id, event, data),
        emitTo: (windowId, event, data) => sendToWindow(webContents.fromId(windowId), { pluginId: id, event, data }),
      },
      // req-883 (SDK 1.163): a group of tools for model calls that name it, and with `mcp` on Drey's MCP server.
      tools: {
        register: (provider) => {
          const tools = this.deps.conversationTools;
          return tools === undefined ? () => undefined : track(registerToolGroup({ tools, mcp: this.deps.mcpTools, caller: toolCaller }, id, provider));
        },
      },
      // SDK 1.236 (ADR-0163): the plugin's documents that take comments; they go with the plugin.
      comments: {
        registerDocuments: (source) => track(this.deps.commentDocuments.register(id, source)),
      },
      drawings: { registerEngine: (engine) => track(this.registerDrawingEngine(engine, id)) },
      // SDK 1.243 (ADR-0175): what a model may read about the plugin; it goes with the plugin.
      guides: {
        register: (guide) => (this.deps.guides === undefined ? () => undefined : track(this.deps.guides.register(id, guide))),
        list: () => this.deps.guides?.list() ?? [],
        read: ({ argsJson, vaultIds, signal }) => this.deps.guides?.read({ argsJson, vaultIds, ...(signal === undefined ? {} : { signal }) }) ?? Promise.resolve('Error: this Drey has no guides.'),
      },
      // SDK 1.267 (ADR-0204): what the plugin adds to Pia goes with it.
      abilities: pluginAbilities(this.deps.abilities, id, track),
      chats: (this.deps.ownerChats ?? NO_CHATS).of(id, track),
      models: { register: (source) => (this.deps.modelSources === undefined ? () => undefined : track(this.deps.modelSources.register(id, source))) },
      // SDK 1.270 (ADR-0208): the memory is Drey's; a plugin asks for it here.
      memory: this.deps.memory ?? NO_MEMORY,
      // SDK 1.250 (ADR-0181): read only; what is in use is the owner's press. Who has one goes with the plugin.
      skills: { ...(this.deps.skills ?? NO_SKILLS), registerUsers: (users) => track((this.deps.skills ?? NO_SKILLS).registerUsers(users)) },
      companion: {
        registerLayers: (provider) => plugin.guards.track(this.companion.registerLayers(provider, id)),
        layersProvider: () => (this.companionOf === null || this.deps.turnProfiles?.mayUse(this.companionOf) !== false ? this.companion.layersProvider() : null),
        memoryChanged: () => this.deps.memoryChanged?.(),
      },
      // SDK 1.177 (req-988): the Terminal plugin's runner only; deactivation drops it.
      terminal: {
        registerCommandRunner: (runner) => track(this.commandRunners.register(id, runner)),
        commandRunner: () => this.commandRunners.current(),
      },
      // SDK 1.246 (ADR-0177): the browser plugin's tabs read pages for the Assistant.
      webTabs: {
        registerReader: (make) => (this.deps.webTabs === undefined ? () => undefined : track(this.deps.webTabs.register(id, make))),
        answer: (needId, answer) => this.deps.webTabs?.answer(id, needId, answer) ?? false,
      },
      // The host's one catalog instance (SDK 1.46, ADR-0091) -- shared with
      // the base's own main-side strings, so the missing-key reporter main
      // set at startup covers plugins too. The names a plugin sets stand while it runs.
      i18n: withOwnedNames(i18n, track),
      log: (message, level) => this.deps.log(`plugin "${id}": ${message}`, level ?? 'info'),
    };
  }

  /** `ctx.vault`; what a plugin claims there by its id is refused once it has ended. */
  private buildVault(plugin: ActivatedPlugin, track: (letGo: Unsubscribe) => Unsubscribe): MainPluginContext['vault'] {
    const { id, name } = plugin.discovered.manifest;
    const vault = buildVaultContext(
      id,
      this.deps,
      name,
      (cb) => {
        this.vaultChangeCallbacks.push(cb);
        return track(() => removeItem(this.vaultChangeCallbacks, cb));
      },
      this.noteSweeper,
    );
    return {
      ...vault,
      markManaged: (vaultId) => {
        if (plugin.registrations.allows()) {
          vault.markManaged(vaultId);
        }
      },
      onNewWorkspaceFolder: (prepare) => track(vault.onNewWorkspaceFolder(prepare)),
      routeDocuments: (route) => plugin.guards.track(vault.routeDocuments(route)),
    };
  }

  /** `ctx.app`: the window and the quit hook. */
  private buildAppContext(plugin: ActivatedPlugin, track: (letGo: Unsubscribe) => Unsubscribe): MainPluginContext['app'] {
    return {
      onMainWindowCreated: (cb) => {
        this.mainWindowCreatedCallbacks.push(cb);
        // Window-first startup (milestone 61): a plugin subscribing
        // after the window exists gets it replayed (microtask, so the
        // subscribe call returns first) — identical behaviour to a
        // plugin that activated before the window was created.
        const existing = this.currentMainWindow;
        if (existing !== null && !existing.isDestroyed()) {
          queueMicrotask(() => {
            if (!existing.isDestroyed()) {
              this.runGuarded(() => cb(existing), 'onMainWindowCreated');
            }
          });
        }
        return track(() => removeItem(this.mainWindowCreatedCallbacks, cb));
      },
      getMainWindow: () => this.deps.getMainWindow(),
      pickFile: (options) => this.dialogs.pickFile(options),
      ask: (options) => this.dialogs.ask(options),
      answerClientCertificates: (take) => (this.deps.certificates === undefined ? () => undefined : track(this.deps.certificates.register(plugin.discovered.manifest.id, take))),
      onWillQuit: (cb) => {
        plugin.willQuitCallbacks.push(cb);
        return track(() => removeItem(plugin.willQuitCallbacks, cb));
      },
      registerQuitGuard: (guard, ends) => {
        plugin.quitGuards.push(guard);
        if (ends !== undefined) {
          plugin.quitEndings.push(ends);
        }
        return track(() => {
          removeItem(plugin.quitGuards, guard);
          if (ends !== undefined) {
            removeItem(plugin.quitEndings, ends);
          }
        });
      },
      onOpenRequest: (handler) => {
        plugin.openRequestCallbacks.push(handler);
        return track(() => removeItem(plugin.openRequestCallbacks, handler));
      },
      appVersion: app.getVersion(),
      /** `<userData>` — app-data roots a plugin may build on (SDK 1.27:
       *  the fleet's `<userData>/fleet`). Never the vault. */
      userRoot: this.deps.userRoot,
    };
  }

  private runGuarded(fn: () => void, what: string): void {
    try {
      fn();
    } catch (error) {
      this.deps.log(`plugin ${what} callback failed: ${String(error)}`, 'error');
    }
  }
}

function removeItem<T>(list: T[], item: T): void {
  const index = list.indexOf(item);
  if (index !== -1) {
    list.splice(index, 1);
  }
}

/** One level of `export default` interop: `{ default: x }` -> `x`. */
function unwrapDefault(value: unknown): unknown {
  const candidate = value as { default?: unknown } | null;
  if (
    candidate !== null &&
    typeof candidate === 'object' &&
    'default' in candidate &&
    candidate.default !== undefined
  ) {
    return candidate.default;
  }
  return value;
}
