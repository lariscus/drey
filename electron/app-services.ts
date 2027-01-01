import * as fs from 'node:fs';
import { app, type BrowserWindow, powerMonitor, session, shell, webContents } from 'electron';
import * as path from 'node:path';
import { CommentDocumentRegistry } from '../shared/comment-documents';
import { companionSignature, sameAuthor } from '../shared/review';
import { followAssistantName } from './assistant-name';
import { ownerName } from './owner-name';
import { IPC_CHANNELS, type VaultRegistration } from '../shared/ipc-api';
import { AppConfigStore } from './app-config';
import { DailyNoteManager } from './daily-note';
import { DayEntryWriter, NoAnswerError } from './quick-capture';
import { attachedOfficeLine, OFFICE_MAX_BYTES, type OfficeReader, type OfficeReading, type OfficeWindow } from '../shared/office-files';
import { attachedPdfLine, isPdfPath, PDF_MAX_BYTES, type PdfReader, type PdfReading, type PdfWindow } from '../shared/pdf-text';
import type { VaultToolDeps } from '../shared/vault-tools';
import { ChangeStepStore } from './change-steps/change-step-store';
import { ChangeSteps } from './change-steps/change-steps';
import { DREY_ABILITY, folderUse } from '../shared/app-config';
import { AgentPlugins, AgreedStore, BroughtSkills, folderJudge, GithubSkills, HttpGithubClient } from './agent-plugins';
import { folderOfPlace } from '../shared/agent-plugins';
import { SkillStore, createAgentSkills, createSkills, type SkillShelf, type SkillUsersRegistry } from './skills';
import { NoteHistoryStore } from '../packages/workspace/src/note-history/note-history-store';
import { NoteLocks } from '../packages/workspace/src/note-history/note-locks';
import type { JudgeNote, McpWriteBridge, OpenDocsBridge, ToolApprovalBridge } from './ipc';
import { LlmDebugLog, LlmRouter, LlmTaskRegistry, buildClients } from './llm';
import { ForeignReads, LinkGuardedVault, McpHttpTransport, PluginMcpTools, VaultTools, askForCaller, createVaultMcpServer, mcpCaller } from './mcp';
import { noteMcpKeyUse } from './mcp-keys';
import type { ClosedToTools } from '../shared/vault-tools';
import { isLinked, judgeOutside } from '../shared/node/outside-path';
import { FileProcess } from './file-program/file-process';
import { OfficeFiles } from './office-write/office-files';
import { ReadPoint } from './access/read-point';
import { AssistantToolbox, McpClientManager, createMcpClientManager } from './mcp-client';
import { BlockedSitesFile } from './web-tabs/blocked-sites-file';
import { dreyPorts } from './web-tabs/drey-ports';
import type { ClientCertificateDoor } from './client-certificates';
import { KnownAddresses } from './web-tabs/known-addresses';
import { OwnTabs } from './web-tabs/own-tabs';
import { OpenedPages } from './web-tabs/opened-pages';
import { OwnTabsUse } from './web-tabs/own-tabs-use';
import { PageReading, plainReading } from './web-tabs/page-reading';
import { ReadTabs } from './web-tabs/read-tabs';
import { WebPictures } from './web-tabs/web-pictures';
import { siteGate } from './web-tabs/sites';
import { TabReleases } from './web-tabs/tab-releases';
import { WebTabs } from './web-tabs/web-tabs';
import { NoteManager } from './note-manager';
import { OwnWriteLedger } from './own-write-ledger';
import { createOfferedPlugins, type OfferedAtStart } from './offered-plugins';
import { dreyAbility } from './drey-ability';
import { createPluginProjects, type PluginProjects } from './plugin-projects';
import { AskedInstalls, DocumentRoutes, DREY_TOOL_NAMES, judgeRead, ManagedVaults, PluginConfigStore, PluginDialogs, PluginHost, PluginInstaller, type PluginHostDeps } from './plugin-host';
import { SessionBackupStore } from './session';
import { SpellcheckService } from './spellcheck';
import { WorkerSpellEngine } from './worker-spell-engine';
import { createPlantUmlRenderer, PlantUmlRenderer } from './plantuml';
import { UpdateService, type UpdateServiceDeps } from './updater/update-service';
import { QUIT_WAITS_MS } from './last-steps';
import { canInstallOwn, ownVersionsOf, type OwnVersionParts } from './own-versions';
import { VaultChangeAnnouncer } from './vault-change-announcer';
import { VaultManager } from './vault-manager';
import { WorkspaceGit, WorkspaceManager } from './workspace';
import { moveForOwner } from './owner-move';
import { noteFiling } from './note-filing';
import { NodeRepoHost } from './repo-tools';
import { settledProgram } from '../shared/node/program-search';
import { systemWay } from '../shared/node/system-way';
import { RepoTools, type RepoRef } from '../shared/repo-tools';
import type { VaultEntryHolds } from './vault-entry-in-use';
import { watchVaultFolder } from './vault-fs-watcher';
import { VaultWatcher } from './vault-watcher';
import { createConsoleLog } from './console-log';
import { logLine } from './logger';
import { i18n } from '../shared/i18n';
import { createSearchPart, PatternRunner, type SectionIndex } from './search';
import { TopicPages } from './topic-page';
import { DreyService, serviceHomeOf } from './service';
import { BudgetLedger, BudgetService } from './budget';
import { AttachmentGate, chatJudge, ConversationChats, ConversationTitleService, ConversationTools, ConversationTurns, createChatNoteStore, OwnerChatsDoor, TurnProfiles, TurnProject } from './conversation';
import { createAbilities } from './abilities';
import { ModelSources, PluginModelClient } from './plugin-models';
import { activeLlm } from '../shared/config/plugin-model';
import { createMemory, type MemoryPage } from './memory';
import { createGuides } from './guides';
import { atomicWriteFile } from './safe-file';
import { deskDistDir } from './app-paths';
import { ModelPictures, sightFileIn } from './pictures';

/** What building the services needs from the window-and-lifecycle half. */
export interface AppServicesDeps {
  readonly getMainWindow: () => BrowserWindow | null;
  /** Quits through the exit prompt, makes Drey Service ready for an update, and runs the step once the window is closed. */
  readonly quitToInstall: UpdateServiceDeps['quitThen'];
  /** Starts Drey again, through the ordinary quit with its questions. */
  readonly restart: () => void;
  /** Confirms an MCP / plugin vault write with the user (ADR-0021). */
  readonly mcpWriteBridge: McpWriteBridge;
  /** Asks the user about one external tool call (ADR-0063). */
  readonly toolApprovalBridge: ToolApprovalBridge;
  /** The editor's open tabs, for the vault tools (ADR-0071). */
  readonly openDocsBridge: OpenDocsBridge;
  /** Per-plugin activation telemetry (the log file and the splash). */
  readonly onPluginActivated: NonNullable<PluginHostDeps['onPluginActivated']>;
  /** SDK 1.179: whether the external-file gate served the file read-only this session (no turn takes it). */
  readonly servedReadOnly: (absolutePath: string) => boolean;
  /** Who answers a site that asks for a certificate of the owner's. */
  readonly certificates: Pick<ClientCertificateDoor, 'register'>;
}

/** Every long-lived object of the main process, built once at startup. */
export interface AppServices {
  readonly appConfig: AppConfigStore;
  readonly noteHistory: NoteHistoryStore;
  /** What requests changed in the notes, until Done or Undo. */
  readonly changeSteps: ChangeSteps;
  /** The owner's skills and the versions he put into use (ADR-0181). */
  readonly skills: SkillShelf;
  readonly skillUsers: SkillUsersRegistry;
  /** The folders in the Agent Plugins form he connected (ADR-0204). */
  readonly agentPlugins: AgentPlugins;
  /** What Pia remembers, for the settings (ADR-0208). */
  readonly memoryPage: MemoryPage;
  /** Brings the tool servers in line with the settings and the connected folders. */
  readonly syncToolServers: () => Promise<void>;
  /** The save lock (ADR-0060), one per note across Drey and Drey Service. */
  readonly noteLocks: NoteLocks;
  readonly vaultManager: VaultManager;
  /** Documents plugins write through their own engine (SDK 1.44; by path since SDK 1.121, req-725). */
  readonly documentRoutes: DocumentRoutes;
  /** The workspaces (ADR-0116): hand the vault manager its sources once this device has them. */
  readonly workspaces: WorkspaceManager;
  readonly vaultAnnouncer: VaultChangeAnnouncer;
  readonly vaultWatcher: VaultWatcher;
  readonly dailyNotes: DailyNoteManager;
  /** The one way into the day's note for an entry: quick capture, the page of a topic and the phone. */
  readonly dayEntries: DayEntryWriter;
  readonly topicPages: TopicPages;
  readonly noteManager: NoteManager;
  readonly llm: LlmRouter;
  readonly llmTasks: LlmTaskRegistry;
  readonly llmDebug: LlmDebugLog;
  /** The models plugins bring for Pia (ADR-0211). */
  readonly modelSources: ModelSources;
  readonly turnProfiles: TurnProfiles;
  readonly vaultTools: VaultTools;
  /** The pictures models are shown (ADR-0186). */
  readonly pictures: ModelPictures;
  readonly mcpHttp: McpHttpTransport;
  readonly mcpClients: McpClientManager;
  readonly webTabs: WebTabs;
  readonly blockedSites: BlockedSitesFile;
  readonly pluginHost: PluginHost;
  readonly pluginInstaller: PluginInstaller;
  /** The publisher's own plugins (ADR-0233). */
  readonly offeredPlugins: OfferedAtStart;
  /** *New plugin…* (ADR-0197). */
  readonly pluginProjects: PluginProjects;
  readonly spellcheck: SpellcheckService;
  /** PlantUML through the installed jar (req-654c). */
  readonly plantuml: PlantUmlRenderer;
  /** The read point's verdict on one note, for the window. */
  readonly judgeNote: JudgeNote;
  readonly sessionBackups: SessionBackupStore;
  readonly updateService: UpdateService;
  /** The owner's own versions (ADR-0165); null where Drey cannot install one. */
  readonly ownVersions: OwnVersionParts | null;
  /** The month budget per API key (req-871). */
  readonly budgets: BudgetService;
  /** Drey's side of Drey Service. */
  readonly dreyService: DreyService;
  /** The responders' turns and their Stop (req-878, ADR-0133). */
  readonly conversationTurns: ConversationTurns;
  /** The base's chat notes served to the window (req-945, ADR-0133). */
  readonly conversationChats: ConversationChats;
}

/** Services' and plugins' log: the console, and `drey.log` for a warning or an error (D-181). */
const consoleLog = createConsoleLog(logLine);

/**
 * Builds the main process's services and wires them to each other. Nothing
 * here creates a window, registers a handler or starts anything that runs
 * on its own (the watcher, the MCP endpoint, plugin activation) -- that is
 * `main.ts`, which decides when.
 *
 * Construction order is forced in two places: the own-write ledger and the
 * history exist before the vault manager, and the plugin host comes after
 * the vault tools it is handed. The tools in turn read the plugin host's
 * providers, so they get closures over the local `pluginHost` variable
 * that are only called once everything is built.
 */
export function buildAppServices(deps: AppServicesDeps): AppServices {
  let pluginHost: PluginHost | null = null;

  // The own-write ledger records every mutating vault-manager call so the
  // watcher can drop the app's own echoes (ADR-0045).
  const ownWrites = new OwnWriteLedger();
  const appConfig = new AppConfigStore();
  followAssistantName(appConfig, ownerName());
  // Local note history (ADR-0060): earlier versions under the user-data
  // dir, fed by every vault write. Expired versions go once per start.
  // The save lock (ADR-0060): one per note across Drey and Drey Service, its files beside the
  // history and never in a vault; the history's own index takes it too, as the service writes there for a phone.
  const historyRoot = path.join(app.getPath('userData'), 'history');
  const noteLocks = new NoteLocks(path.join(historyRoot, '.locks'));
  const noteHistory = new NoteHistoryStore({
    root: historyRoot,
    limits: () => appConfig.get().vault.history,
    replace: atomicWriteFile,
    locks: noteLocks,
  });
  void noteHistory.sweep();
  // The text before each request, beside the local versions, until he says Done or takes it back.
  const changeStepStore = new ChangeStepStore({ root: path.join(app.getPath('userData'), 'change-steps'), replace: atomicWriteFile, locks: noteLocks, log: (message) => console.warn(message) });
  void changeStepStore.sweep().catch((error: unknown) => console.warn('[change-steps]', error));
  // A folder rename releases the watcher's handles for the rename (D-172);
  // the watcher is built below, the closure reads it at call time.
  const vaultEntryHolds: VaultEntryHolds = {
    releaseWhile: <T>(vaultId: string, op: () => Promise<T>, folder?: string): Promise<T> => vaultWatcher.releaseWhile(vaultId, op, folder),
  };
  const vaultManager: VaultManager = new VaultManager(ownWrites, noteHistory, vaultEntryHolds, noteLocks);
  vaultManager.setCommentsLeft((left) => deps.getMainWindow()?.webContents.send(IPC_CHANNELS.commentsLeft, left));
  noteHistory.setChatsDirs((vaultId) => vaultManager.chatsDirOf(vaultId));
  // Workspaces (ADR-0116, req-494): when this device has them, they replace
  // the plain vault registry before anything reads it.
  // The installed git for clones (ADR-0065): the git plugin's program setting, else `git` on PATH.
  const gitConfig = new PluginConfigStore(path.join(app.getPath('userData'), 'plugins'));
  const gitProgram = async (): Promise<string> => settledProgram(((await gitConfig.get<string>('git', 'gitPath').catch(() => undefined)) ?? '').trim() || 'git');
  const workspaces = new WorkspaceManager(
    vaultManager,
    undefined,
    new WorkspaceGit(gitProgram),
  );
  workspaces.useKnownNotes((vaultId) => noteHistory.paths(vaultId));
  workspaces.start();
  const vaultAnnouncer = new VaultChangeAnnouncer(() => pluginHost, deps.getMainWindow);
  // The active workspace's daily, templates and prompts folders (req-600) overlay the device's
  // settings. A changed templates or prompts folder shifts what the plugins' indexes exclude and
  // what the window lists, as the same change through `config:change` does.
  workspaces.useDeviceNoteFolders(() => appConfig.deviceNoteFolders());
  vaultManager.useNotesHome(() => workspaces.dailyNotesHome());
  workspaces.useNoteFolders((folders) => {
    const before = appConfig.get().templates;
    appConfig.useNoteFolders(folders);
    const after = appConfig.get().templates;
    if (after.dir !== before.dir || after.promptsDir !== before.promptsDir) {
      vaultAnnouncer.announceFullRefresh();
    }
  });
  const vaultWatcher = new VaultWatcher({
    vaults: () => vaultManager.listVaults().filter((vault) => vault.exists),
    isEnabled: () => appConfig.get().vault.watch,
    ledger: ownWrites,
    announcer: {
      announceFullRefresh: (vaultId) => vaultAnnouncer.announceFullRefresh(vaultId),
      announceExternal: (changes) => {
        vaultAnnouncer.announceExternal(changes);
        void changeSteps.goneOutside(changes.vaultId, changes.deletedPaths).catch((error: unknown) => console.warn('[change-steps]', error));
      },
    },
    vaultsInside: (root) => vaultManager.vaultsInside(root),
    watchFactory: watchVaultFolder,
    log: consoleLog,
  });
  const dailyNotes = new DailyNoteManager(vaultManager, appConfig, (vaultId, paths) =>
    vaultAnnouncer.announceExternal({ vaultId, changedPaths: paths, deletedPaths: [] }),
    () => workspaces.dailyNotesHome(),
  );
  const llmDebug = new LlmDebugLog();
  // The provider router (ADR-0047): one client per implemented backend,
  // picked per call from `llm.provider` -- switching in Settings applies
  // on the next request, no restart.
  const modelSources = new ModelSources((message) => consoleLog(message, 'warn'));
  // Whoever serves a turn asks the settings here, never `appConfig`: its profile lies over them.
  const turnProfiles = new TurnProfiles({ settings: () => appConfig.get(), pluginModel: (at) => modelSources.pickOf(at) });
  const llm = new LlmRouter(turnProfiles, buildClients(turnProfiles, llmDebug), new PluginModelClient(turnProfiles, modelSources));
  const llmTasks = new LlmTaskRegistry();
  // The vault tool set (ADR-0021): one instance backs both the MCP
  // server and the assistant's in-process tool-calling loop.
  const isNote = (file: string): boolean => file.toLowerCase().endsWith('.md');
  // D-274: the tools reach the vault through the link guard -- nothing of theirs lands outside it. The owner's
  // own saves, renames and deletes go to the vault manager directly.
  const documentRoutes = new DocumentRoutes();
  const commentDocuments = new CommentDocumentRegistry((message) => console.warn(message));
  const closedToTools: ClosedToTools = (vaultId, file, absolute) => documentRoutes.closedToTools(vaultId, file, absolute);
  const toolVault = new LinkGuardedVault(vaultManager, closedToTools);
  // The regular expressions of the Search panel and of the models: on a thread that can be stopped (ADR-0154).
  const patterns = new PatternRunner(path.join(__dirname, 'search', 'pattern-worker.js'), () => i18n.t('search.pattern_slow'));
  const announceTexts: VaultToolDeps['announce'] = ({ vaultId, changedPaths, deletedPaths }) =>
    vaultAnnouncer.announceExternal({
      vaultId,
      changedPaths: changedPaths.filter(isNote),
      deletedPaths: deletedPaths.filter(isNote),
      otherPaths: [...changedPaths, ...deletedPaths].filter((file) => !isNote(file)),
    });
  // Undo is the owner's own act: it writes through the vault manager, as his saves do.
  const changeSteps = new ChangeSteps({
    store: changeStepStore,
    isGone: async ({ vaultId, path: file }) => (await vaultManager.readFileIfPresent(file, vaultId).catch(() => '')) === null,
    vault: vaultManager,
    openDocs: deps.openDocsBridge,
    announce: announceTexts,
    changed: (note) => deps.getMainWindow()?.webContents.send(IPC_CHANNELS.changeStepsChanged, { vaultId: note.vaultId, path: note.path }),
  });
  vaultManager.setFollower({
    moved: async (from, to) => void (await Promise.all([changeSteps.rename(from, to), skills.shelf.rename(from, to)])),
    gone: async (at) => void (await Promise.all([changeSteps.forget(at), skills.shelf.forget(at)])),
  });
  // A PDF, a Word or an Excel file is read in a program of its own, never here: it may be anybody's.
  const programFile = (...at: string[]): string => path.join(__dirname, ...at).replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked');
  const pdfs: PdfReader = new FileProcess<PdfWindow, PdfReading>(programFile('pdf-text', 'pdf-program.js'), PDF_MAX_BYTES);
  const officeFiles: OfficeReader = new FileProcess<OfficeWindow, OfficeReading>(programFile('office-read', 'office-program.js'), OFFICE_MAX_BYTES);
  // Nor is a picture: it is drawn anew in a window nobody sees, before a model is shown it.
  const pictures = new ModelPictures({
    page: deskDistDir,
    sightFile: sightFileIn(app.getPath('userData')),
    llm,
    connection: () => activeLlm(turnProfiles.get().llm),
    spend: (report) => budgets.addSpend(report),
    readBytes: (file, vaultId, maxBytes) => vaultManager.readBytes(file, vaultId, maxBytes),
  });
  const vaultTools = new VaultTools({
    vault: toolVault,
    pdf: pdfs,
    office: { reader: officeFiles, maker: new OfficeFiles() },
    pictures: pictures.maker,
    steps: changeSteps,
    wroteAfterForeign: (note, sources) => skills.shelf.noteForeign(note, sources),
    matchLines: patterns.matchLines,
    closedToTools,
    documents: commentDocuments,
    // The section-search seam (ADR-0044): the index of Search, a part
    // of the base (ADR-0154).
    getSearchProvider: () => pluginHost?.getSectionSearchProvider() ?? null,
    // The task-index seam (SDK 1.11): reads the tasks plugin's provider.
    getTaskProvider: () => pluginHost?.getTaskQueryProvider() ?? null,
    drawings: () => pluginHost?.getDrawingEngine() ?? null,
    getConfig: () => turnProfiles.get(),
    closing: () => pluginHost?.closing ?? false,
    dayNotes: {
      home: () => {
        const home = workspaces.dailyNotesHome();
        return home === null ? null : { vaultId: home.vaultId, dir: home.daily };
      },
      elsewhere: (at) => workspaces.dayNoteElsewhere(at),
    },
    confirmWrite: ({ creates, ...request }, signal) =>
      askForCaller((named) => deps.mcpWriteBridge.requestConfirmation({ ...request, ...(creates === true ? { mode: 'create' as const } : {}), ...named }, signal)),
    // A move or a delete has no diff to show: the approval dialog asks,
    // without its "Always allow".
    // `outside`: a plugin's own tool, which may change something else than the vault.
    approve: ({ tool, args, reason, foreign, outside }, signal) =>
      askForCaller((named) =>
        deps.toolApprovalBridge.request({ source: outside === true ? 'plugin' : 'vault', sourceName: outside === true ? 'Plugin' : 'Vault', tool, args, once: true, ...(reason !== undefined ? { reason } : {}), ...(foreign !== undefined ? { foreign } : {}), ...named }, signal),
      ),
    mayAsk: () => deps.getMainWindow() !== null,
    // D-274: the move runs its own link rewriter over the guard -- the plan is judged before anything moves.
    rename: (request, mayTravel) => toolVault.rename(request, mayTravel),
    // A tool write bypasses note:save -- run the same external-change
    // round the watcher uses (index events + renderer push, scoped to
    // the touched files and their vault).
    announce: announceTexts,
    announceRefresh: (vaultId, moved) => vaultAnnouncer.announceRename(vaultId, moved),
    // A comment tool wrote a note's review sidecar: an open Comments panel reads it again (ADR-0113).
    announceReview: (vaultId, notePath) =>
      deps.getMainWindow()?.webContents.send(IPC_CHANNELS.reviewChanged, { vaultId, notePath }),
    // A tool reads and changes an open file through its tab (ADR-0071).
    openDocs: deps.openDocsBridge,
  });
  // The assistant's external tools (ADR-0063): the configured MCP
  // servers plus the built-in web_fetch, each behind its approval rule.
  const mcpClients = createMcpClientManager(app.getVersion(), (message, level) =>
    level === 'warn' || level === 'error' ? console.warn(message) : console.log(message),
  );
  // req-611: the Assistant's read-only repository tools over the active workspace's repositories on
  // this device — the installed git (the git plugin's configured path, else `git`) and the file system.
  // ADR-0141: the one read point of this process — every door below asks it, with the reader of the
  // running request.
  // A running turn is judged in its own project, whatever is in front (ADR-0149).
  const turnProject = new TurnProject({
    activeVaultId: () => vaultManager.getActiveVaultId(),
    listVaults: () => vaultManager.listVaults(),
    listAllVaults: () => vaultManager.listAllVaults(),
    listWorkspaces: () => vaultManager.listWorkspaces(),
  });
  const readPoint = new ReadPoint({
    workspaces: () => turnProject.listWorkspaces(),
    repositories: {
      isEnabled: () => workspaces.isEnabled(),
      state: () => {
        const state = workspaces.state();
        return { ...state, workspaces: turnProject.withOwn(state.workspaces), ...(state.notes === undefined ? {} : { notes: turnProject.withOwn([state.notes])[0]! }) };
      },
    },
    // The connection as Settings hold it now — its flag, model, provider and address (`ConnectionView`).
    connection: () => activeLlm(turnProfiles.get().llm),
  });
  const mayUseFolder = (name: string | null): boolean => name === null || turnProfiles.mayUse(folderUse(name));
  const syncToolServers = (): Promise<void> => mcpClients.sync([...appConfig.get().tools.servers, ...agentPlugins.servers()]);
  const agreedStore = new AgreedStore({ root: path.join(app.getPath('userData'), 'agent-plugins'), replace: atomicWriteFile, locks: noteLocks });
  const agentPlugins: AgentPlugins = new AgentPlugins({
    store: agreedStore,
    // The addresses of the tests' own server stand in the environment.
    github: new GithubSkills(new HttpGithubClient({ apiBase: process.env['DREY_GITHUB_API_URL'], rawBase: process.env['DREY_GITHUB_RAW_URL'] })),
    brought: new BroughtSkills(() => pluginHost?.skillFolders() ?? []),
    judge: folderJudge({ readPoint, vaultManager }),
    changed: async () => {
      deps.getMainWindow()?.webContents.send(IPC_CHANNELS.agentPluginsChanged);
      deps.getMainWindow()?.webContents.send(IPC_CHANNELS.skillsChanged);
      await syncToolServers();
    },
    news: () => deps.getMainWindow()?.webContents.send(IPC_CHANNELS.agentPluginsChanged),
    discard: (folder) => shell.trashItem(folder),
    log: (message) => consoleLog(message, 'warn'),
  });
  // ADR-0181: the versions of his skills in use lie in Drey's own data, beside the local versions.
  const skillsRoot = path.join(app.getPath('userData'), 'skills');
  const promptsDirOf = (vaultId: string): string => workspaces.promptsDirOf(vaultId) ?? appConfig.deviceNoteFolders().prompts;
  const skillsChanged = (): void => deps.getMainWindow()?.webContents.send(IPC_CHANNELS.skillsChanged);
  const skills = createSkills({
    vault: vaultManager,
    readPoint,
    packaged: async () => (await agentPlugins.skills()).filter(({ vaultId }) => mayUseFolder(folderOfPlace(vaultId))),
    packagedSkill: (at, reader) => agentPlugins.judgeSkill(at, reader),
    vaults: () => turnProject.listVaults(),
    promptsDirOf,
    openText: async (vaultId, file) => (await deps.openDocsBridge.peek(vaultId, file))?.content ?? null,
    store: new SkillStore({ root: skillsRoot, replace: atomicWriteFile, locks: noteLocks }),
    changed: skillsChanged,
    log: (message) => consoleLog(message, 'warn'),
  });
  const agentSkills = createAgentSkills({ root: skillsRoot, agreed: agreedStore.file, brought: () => pluginHost?.skillFolders().map(({ title, folder }) => ({ title, folder })) ?? [], listWorkspaces: () => vaultManager.listWorkspaces(), promptsDirOf, reader: skills.reader, changed: skillsChanged });
  const repoTools = {
    tools: new RepoTools(new NodeRepoHost(gitProgram)),
    // req-676: each repository carries the workspace's deny list (built-in patterns + `deny:`), and the read point's
    // right as the call's reader reads it.
    repositories: (mayReadPrivate = false): RepoRef[] => readPoint.repositories(mayReadPrivate),
  };
  // The one decision about sites, for plain reading and for the Assistant's tabs.
  const blockedSites = new BlockedSitesFile(app.getPath('userData'));
  const way = systemWay(session.defaultSession);
  const sites = siteGate(app.isPackaged, {
    blocked: () => blockedSites.list(),
    proxied: async (address) => (await way(address)).proxies.length > 0,
    dreyPorts: () => dreyPorts(serviceHomeOf(), [mcpHttp.activePort]),
  });
  const releases = new TabReleases();
  powerMonitor.on('resume', () => releases.networkOver());
  const webTabs = new WebTabs((address) => sites.check(address), (address) => sites.checkTab(address), releases);
  const reads = new ReadTabs();
  const ownTabs = new OwnTabs({ check: (address) => sites.checkTab(address), tabs: webTabs, reads });
  const known = new KnownAddresses();
  const opened = new OpenedPages();
  const assistantToolbox = new AssistantToolbox(
    () => turnProfiles.get(),
    mcpClients,
    (request, signal) => deps.toolApprovalBridge.request(request, signal),
    {
      pages: new PageReading({ check: (address) => sites.check(address), tabs: webTabs, plain: plainReading(sites, pdfs), known, opened }),
      own: ownTabs,
      use: new OwnTabsUse({ check: (address) => sites.checkTab(address), tabs: webTabs, own: ownTabs, releases, reads }),
      reads,
      known,
      pictures: new WebPictures({ sites, opened, maker: pictures.maker }),
    },
    undefined,
    (serverId) => mayUseFolder(agentPlugins.packageOfServer(serverId)),
  );
  // The plugin-tool seam on the MCP server (SDK 1.29, M85): plugins
  // register providers at activation; the server lists and routes them
  // beside the vault tools.
  const pluginMcpTools = new PluginMcpTools(consoleLog);
  // The plugin-managed vault registry (SDK 1.32): plugins claim their
  // structured vaults through ctx.vault.markManaged, the git plugin's
  // read-only guard reads them back through ctx.vault.managedBy.
  const managedVaults = new ManagedVaults();
  vaultManager.setMutationGuard((vaultId, relativePath) => documentRoutes.refusal(vaultId, relativePath));
  vaultManager.setDocumentTitles((vaultId, relativePath, content) => documentRoutes.titleOf(vaultId, relativePath, content));
  // One-click vault registration for plugins (SDK 1.33, T-0045): the
  // same composed round the `vaultAdd` IPC handler runs — register the
  // folder, sync the watcher to the new registry, then one full refresh
  // round so trees, indexes and the Source control panel all follow.
  const registerVaultAt = async (folderPath: string): Promise<VaultRegistration> => {
    // In a workspace (ADR-0116) a folder joins the active workspace as a repository instead.
    const added = workspaces.isEnabled() ? await workspaces.registerAsRepository(folderPath) : vaultManager.addVaultAt(folderPath);
    await vaultWatcher.syncFromConfig();
    vaultAnnouncer.announceFullRefresh();
    return added;
  };
  // The plugin host registers its method handlers during activate().
  // Since milestone 61 discovery+activation STARTS before the window is
  // created and runs while the renderer parses its bundle — every IPC
  // handler that exposes plugin-owned state awaits `activationDone()`,
  // so the renderer can never observe a half-activated host.
  // req-871: the month budget per API key — both settings places and every report of spend.
  const budgets = new BudgetService({
    config: appConfig,
    ledger: new BudgetLedger(path.join(app.getPath('userData'), 'budgets'), {
      readFile: (file) => fs.promises.readFile(file, 'utf8'),
      writeFile: async (file, text) => {
        await fs.promises.mkdir(path.dirname(file), { recursive: true });
        await atomicWriteFile(file, text);
      },
    }, consoleLog),
    now: () => new Date(),
    changed: () => deps.getMainWindow()?.webContents.send(IPC_CHANNELS.budgetChanged),
  });
  // req-877 (ADR-0133): the base's one chat-note store, shared by every writer of a chat note.
  const chatNotes = createChatNoteStore({ vaultManager, project: turnProject, vaultAnnouncer: () => vaultAnnouncer, log: consoleLog });
  // req-874 (ADR-0133): every conversation's title after its first exchange, on the active connection, booked on its key.
  const conversationTitles = new ConversationTitleService({
    chat: (messages, options) => llm.chat(messages, options),
    connection: () => {
      const { enabled, provider, model, baseUrl } = activeLlm(turnProfiles.get().llm);
      return { enabled, provider, model: model ?? null, baseUrl };
    },
    spend: (report) => budgets.addSpend(report),
    log: consoleLog,
  });
  // req-878 (ADR-0133): the responders plugins register in main, and Stop for every turn.
  // req-944: what of a window's attachments may ride a turn — main reads the files, the workspace's rights decide.
  const attachmentGate = new AttachmentGate({
    activeVaultId: () => turnProject.activeVaultId(),
    knowsVault: (vaultId) => turnProject.listVaults().some((vault) => vault.id === vaultId),
    // The read point's reader of the turn: the connection's flag with the model the turn picked.
    readsPrivate: (model) => readPoint.readsPrivate(model),
    access: (mayReadPrivate) => readPoint.access(mayReadPrivate),
    realPath: (vaultId, path) => vaultManager.realPath(path, vaultId),
    readFile: async (vaultId, path) => (await vaultManager.readFile(path, vaultId, { singleLink: true })).content,
    fileLine: (vaultId, path, signal) =>
      isPdfPath(path)
        ? attachedPdfLine(pdfs, () => vaultManager.readBytes(path, vaultId, PDF_MAX_BYTES), signal)
        : attachedOfficeLine(officeFiles, { path, load: () => vaultManager.readBytes(path, vaultId, OFFICE_MAX_BYTES) }, signal),
    otherNames: async (vaultId, path) => {
      const absolute = vaultManager.resolveAssetPath(path, vaultId);
      return absolute === null || isLinked(absolute);
    },
    outside: (absolutePath, mayReadPrivate) => judgeOutside(vaultManager.listWorkspaces(), absolutePath, mayReadPrivate),
    readOnlyExternal: (absolutePath) => deps.servedReadOnly(absolutePath) || documentRoutes.readOnlyFileOf(absolutePath),
    chatsDirOf: (vaultId) => vaultManager.listAllVaults().find((vault) => vault.id === vaultId)?.chatsDir,
  });
  const conversationTurns = new ConversationTurns(attachmentGate, (message) => consoleLog(message, 'warn'), (work) => turnProject.within(work), turnProfiles);
  const judgeChat = chatJudge({ activeVaultId: () => vaultManager.getActiveVaultId(), privacy: conversationTurns.privacy });
  const ownerChats = new OwnerChatsDoor({ off: () => i18n.t('conversation.pia_off'), log: (message) => consoleLog(message, 'warn') });
  const conversationChats = new ConversationChats({ store: chatNotes, holds: (id) => chatNotes.holds(id), responder: (id) => conversationTurns.responder(id), log: (message) => consoleLog(message, 'warn') });
  // ADR-0175: what a model may read about Drey and its plugins, in a call of the Assistant's and over MCP.
  const guides = createGuides(
    (message) => consoleLog(message, 'warn'),
    { assistant: () => i18n.t('conversation.title'), vaults: () => turnProject.listVaults(), access: () => readPoint.access(false), config: () => appConfig.get(), plugins: () => host.listForRenderer() },
    pluginMcpTools,
    (pluginId) => turnProfiles.mayUse(pluginId),
  );
  // req-883 (ADR-0133): the tool groups plugins register once, for the calls that name them and for the MCP server.
  const conversationTools = new ConversationTools((message) => consoleLog(message, 'warn'));
  // ADR-0204: what plugins add to Pia, for her answers, for the owner's click and for the MCP server.
  const abilities = createAbilities({
    config: () => appConfig.get(),
    guides,
    mcp: pluginMcpTools,
    project: turnProject,
    vaultTools,
    approve: (request, signal) => deps.toolApprovalBridge.request(request, signal),
    judge: (file, opts) => judgeRead({ vaultManager, readPoint, packagedSkill: (at, reader) => agentPlugins.judgeSkill(at, reader) }, file, opts),
    pictures: pictures.maker,
    mayUse: (pluginId) => turnProfiles.mayUse(pluginId),
    reserved: DREY_TOOL_NAMES,
    log: (message) => consoleLog(message, 'warn'),
  });
  // ADR-0208: what Pia remembers, in the owner's own files. Crew writes the same ones and takes the same locks.
  const memoryPageStale = (): void => deps.getMainWindow()?.webContents.send(IPC_CHANNELS.memoryChanged);
  const { memory, page: memoryPage } = createMemory({
    newWorkspacesIn: () => (workspaces.isEnabled() ? workspaces.state().newWorkspacesIn : null),
    workspaces: () => turnProject.listWorkspaces(),
    readPoint,
    serviceHome: serviceHomeOf(),
    gitProgram,
    changed: () => {
      memoryPageStale();
      host.companion.layersProvider()?.proposed?.changed();
    },
    proposed: () => host.companion.layersProvider()?.proposed,
    log: (message) => consoleLog(message, 'warn'),
  });
  // Only the installer for Windows ends what runs from Drey's folder. On Linux a running program keeps its files: the old
  // AppImage stays mounted while one runs from it, and a package puts new files beside the open ones.
  const installedOnWindows = app.isPackaged && process.platform === 'win32';
  const pluginsFolder = path.join(app.getPath('userData'), 'plugins');
  const extraPlugins = process.env['DREY_EXTRA_PLUGIN_DIR'] ?? '';
  const dreyService = new DreyService({
    // The compiled tree: this file is `dist-electron/electron/app-services.js`.
    entry: path.join(__dirname, '..', 'packages', 'drey-service', 'src', 'service-entry.js'),
    plugins: pluginsFolder,
    partsReady: () => host.activationDone(),
    foreign: () => i18n.t('settings.service.foreign'),
    newer: () => i18n.t('settings.service.newer'),
    nothing: () => i18n.t('settings.service.start_nothing'),
    packaged: app.isPackaged,
    updateEndsNothing: app.isPackaged && process.platform === 'linux',
    installedIn: installedOnWindows ? path.dirname(process.execPath) : null,
    runtime: installedOnWindows ? { program: process.execPath, electronVersion: process.versions.electron, drey: app.getAppPath(), plugins: [pluginsFolder, ...(extraPlugins === '' ? [] : [extraPlugins])], ownPlugins: path.join(__dirname, '..', 'plugins') } : null,
    log: consoleLog,
  });
  let sectionIndex: SectionIndex | null = null;
  const host: PluginHost = new PluginHost({
    dreyService,
    baseParts: [{ manifest: { id: 'search', name: 'Search', version: '1.0.0', apiVersion: 1 }, module: createSearchPart(patterns, (index) => (sectionIndex = index)) }],
    // `__dirname` is `dist-electron/electron`, so the built-ins the plugin
    // build script emits live one level up.
    builtinRoot: path.join(__dirname, '..', 'plugins'),
    userRoot: path.join(app.getPath('userData'), 'plugins'),
    extraRoot: process.env['DREY_EXTRA_PLUGIN_DIR'] ?? null,
    // A second Drey on the same data (`DREY_MULTI_INSTANCE`) does not have the lock.
    ownsUserData: app.hasSingleInstanceLock(),
    getMainWindow: deps.getMainWindow,
    vaultManager,
    appConfig,
    llm,
    llmTasks,
    vaultTools,
    managedVaults,
    documentRoutes,
    commentDocuments,
    registerVaultAt,
    assistantToolbox,
    webTabs,
    certificates: deps.certificates,
    repoTools,
    readPoint,
    pictures,
    // req-812: the owner's Confirm on Pia's *Rename note* card — the base's vault_move, his click its approval.
    moveNote: (input) =>
      moveForOwner(
        {
          tools: vaultTools,
          // Nothing leaves a Private folder unasked, so its reader may be assumed.
          attachments: () => ({ denyList: true, access: readPoint.access(true) }),
          vaults: () => vaultManager.listAllVaults(),
          listMarkdown: (vaultId, under) => vaultManager.listMarkdownFiles(vaultId, under),
          read: async (file, vaultId) => (await vaultManager.readFile(file, vaultId)).content,
          writeAnnounced: async (file, content, vaultId) => {
            await vaultManager.writeFile(file, content, vaultId, { origin: 'assistant' });
            vaultAnnouncer.announceExternal({ vaultId, changedPaths: [file], deletedPaths: [] });
          },
        },
        input,
      ),
    noteFiling: noteFiling({ tools: vaultTools, access: (mayReadPrivate) => readPoint.access(mayReadPrivate), vaults: () => vaultManager.listVaults() }),
    mcpTools: pluginMcpTools,
    confirmWrite: (request, signal) => askForCaller((named) => deps.mcpWriteBridge.requestConfirmation({ ...request, ...named }, signal)),
    peekOpenDoc: (vaultId, path) => deps.openDocsBridge.peek(vaultId, path),
    applyOpenDoc: (vaultId, path, change, origin) => deps.openDocsBridge.apply(vaultId, path, change, { save: true, origin, reveal: false }),
    unsavedOpenDocs: () => deps.openDocsBridge.unsaved(),
    // req-680: Pia's journal creates the day's note through the quick capture's path, without its empty time heading.
    ensureDailyNote: (date) => dailyNotes.ensureNote(date, { timeHeading: false }),
    dailyNotePlace: (date) => dailyNotes.placeOf(date),
    addDayEntry: (text) =>
      dayEntries.add({ text, clipping: null }).then(
        () => 'written',
        (error: unknown) => (error instanceof NoAnswerError ? 'unsure' : Promise.reject(error as Error)),
      ),
    // req-526: the crew home is made at `<New workspaces in>\.crew` on a device that works in workspaces.
    newWorkspacesIn: () => (workspaces.isEnabled() ? workspaces.state().newWorkspacesIn : null),
    prepareNewWorkspaces: (prepare) => workspaces.prepareWith(prepare),
    // ADR-0060: where the history lives, for Drey Service's phone saves (the tickets plugin pushes it).
    noteHistoryPlace: () => noteHistory.place(),
    budgets,
    chatNotes,
    conversationTitles,
    turnProject,
    turnProfiles,
    conversationTurns,
    judgeChat,
    conversationTools,
    guides,
    abilities,
    ownerChats,
    modelSources,
    memory,
    memoryChanged: memoryPageStale,
    skills: agentSkills.plugin,
    registeredWorkspaces: agentSkills.registered,
    packagedSkill: (at, reader) => agentPlugins.judgeSkill(at, reader),
    packagedServers: () => agentPlugins.servers(),
    // Plugin vault writes that must be visible immediately (chat notes)
    // run the same external-change round as an MCP write.
    vaultAnnouncer: () => vaultAnnouncer,
    onPluginActivated: deps.onPluginActivated,
    pluginsFor: (askedBy) => askedInstalls.contextFor(askedBy),
    log: consoleLog,
  });
  pluginHost = host;
  const topicPages = new TopicPages({
    index: async () => {
      // A page restored at the start must not read what is not registered yet.
      await host.activationDone();
      if (sectionIndex === null) {
        throw new Error(i18n.t('topic.no_index'));
      }
      return sectionIndex;
    },
    vaults: () => vaultManager.listVaults(),
    dailyDir: () => appConfig.get().daily.dir,
    read: (path, vaultId) => vaultManager.readFile(path, vaultId),
    tabs: deps.openDocsBridge,
    tasks: () => host.getTaskQueryProvider(),
  });
  // Local plugin packages: install/remove under the same user
  // root the host discovers from.
  const pluginInstaller = new PluginInstaller({
    userRoot: path.join(app.getPath('userData'), 'plugins'),
    pluginHost: host,
    dreyVersion: app.getVersion(),
    log: consoleLog,
  });
  const askedInstalls = new AskedInstalls({
    userRoot: pluginsFolder,
    installer: pluginInstaller,
    dialogs: new PluginDialogs(deps.getMainWindow),
    running: (id) => host.listForRenderer().find((plugin) => plugin.id === id && plugin.status === 'active')?.version ?? null,
    restart: deps.restart,
  });
  const offeredPlugins = createOfferedPlugins({ host, installer: pluginInstaller, gitProgram, log: consoleLog });
  const pluginProjects = createPluginProjects({ workspaces, gitProgram, pluginNamed: async (id) => (await host.pluginNames()).get(id) ?? null, log: consoleLog });
  void pluginProjects.sweep().catch((error: unknown) => consoleLog(`new plugin: ${String(error)}`, 'warn'));
  const noteManager = new NoteManager(vaultManager, {
    onNoteSaved: (hook) => host.save.onNoteSaved(hook),
    emitNoteSaved: (event) => host.emitNoteSaved(event),
    noteWritten: (vaultId, file) => host.emitVaultChange({ kind: 'write', path: file, vaultId }),
  }, documentRoutes);
  const spellcheck = new SpellcheckService(
    appConfig,
    new WorkerSpellEngine(path.join(__dirname, 'spell-worker.js')),
  );
  const plantuml = createPlantUmlRenderer(appConfig, path.join(app.getPath('userData'), 'plantuml-cache'));
  const programsRead = new ForeignReads();
  const mcpHttp = new McpHttpTransport(
    () => createVaultMcpServer(vaultTools, app.getVersion(), pluginMcpTools, () => ({ ...readPoint.mcpCallOptions(), ...commentAuthor() }), programsRead),
    () => appConfig.get().mcp,
    (name) => noteMcpKeyUse(appConfig, name),
  );
  const sessionBackups = new SessionBackupStore();
  // The in-app update system (ADR-0074): inert unless this is a packaged
  // Windows NSIS build; main.ts decides when the startup check runs.
  const ownVersions = !canInstallOwn()
    ? null
    : ownVersionsOf({
        folder: () => appConfig.get().updates.ownFolder,
        manifests: () => host.installedManifests(),
        pluginNames: () => host.pluginNames(),
        isUp: (id) => ['active', 'disabled'].includes(host.listForRenderer().find((plugin) => plugin.id === id)?.status ?? ''),
        work: async (next) => ({
          agents: (await dreyService.workAtQuit(QUIT_WAITS_MS)).count,
          agentsStay: await dreyService.update.wouldStay(next),
          answers: conversationTurns.runningCount,
          programs: await host.quitEndings(),
        }),
      });
  const dayEntries = new DayEntryWriter({
    days: dailyNotes,
    vault: vaultManager,
    notes: noteManager,
    tabs: deps.openDocsBridge,
    announce: (changes) => vaultAnnouncer.announceExternal(changes),
  });
  const updateService = new UpdateService({
    getMainWindow: deps.getMainWindow,
    quitThen: deps.quitToInstall,
    appConfig,
    pluginsStoppedBy: (sdk) => host.pluginsStoppedBy(sdk),
    own: ownVersions?.source ?? null,
  });
  abilities.register(
    DREY_ABILITY,
    dreyAbility({
      workspaces,
      plugins: pluginProjects,
      updates: updateService,
      offered: offeredPlugins.plugins,
      changed: async () => {
        vaultAnnouncer.announceFullRefresh();
        await vaultWatcher.syncFromConfig();
      },
      openWorkspace: (id, windowId) => webContents.fromId(windowId)?.send(IPC_CHANNELS.workspaceOpen, id),
    }),
  );

  return {
    appConfig,
    noteHistory,
    changeSteps,
    skills: skills.shelf,
    skillUsers: agentSkills.users,
    agentPlugins,
    memoryPage,
    syncToolServers,
    noteLocks,
    vaultManager,
    documentRoutes,
    workspaces,
    vaultAnnouncer,
    vaultWatcher,
    dailyNotes,
    dayEntries,
    topicPages,
    noteManager,
    llm,
    llmTasks,
    llmDebug,
    modelSources,
    turnProfiles,
    vaultTools,
    pictures,
    mcpHttp,
    mcpClients,
    webTabs,
    blockedSites,
    pluginHost: host,
    pluginInstaller,
    offeredPlugins,
    pluginProjects,
    spellcheck,
    plantuml,
    judgeNote: (path, opts) => judgeRead({ vaultManager, readPoint }, path, opts),
    sessionBackups,
    updateService,
    ownVersions,
    budgets,
    dreyService,
    conversationTurns,
    conversationChats,
  };
}

/** A connected program signs its comments with the name of its key, unless that is one of the Assistant's names. */
function commentAuthor(): { author?: string } {
  const program = mcpCaller()?.program ?? null;
  return program === null || sameAuthor(program, companionSignature(undefined)) ? {} : { author: program };
}

/** Starts / stops the localhost MCP HTTP endpoint to match the current config. */
export async function syncMcpHttpTransport(
  transport: McpHttpTransport,
  appConfig: AppConfigStore,
): Promise<void> {
  const { enabled, httpEnabled, httpPort } = appConfig.get().mcp;
  try {
    if (enabled && httpEnabled) {
      await transport.start(httpPort);
    } else {
      await transport.stop();
    }
  } catch (err) {
    console.warn(
      `MCP HTTP endpoint on 127.0.0.1:${httpPort} could not start: ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
  }
}
