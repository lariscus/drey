import type { ChangeStep, StepRange } from '../shared/change-steps';
import type { AcceptOutcome, AcceptRequest } from '../shared/ipc/change-steps';
import type { ConfigChange } from '../shared/config/config-change';
import type { ToolApprovalMode } from '../shared/config/schema';
import type { MemoryPagePart, MemoryPageRef, MemoryPageReply, MemorySettled, MemoryWaiting, MemoryWaitingRef } from '../shared/ipc/memory';
import type { AgentPluginOutcome, AgentPluginPick, AgentPluginView } from '../shared/ipc/agent-plugins';
import { contextBridge, ipcRenderer, IpcRendererEvent, webUtils } from 'electron';
import {
  AppConfig,
  BlockedSitesState,
  CaptureHotkeyStatus,
  CustomDictionary,
  DreyApi,
  DraftSaveRequest,
  EditCommand,
  ExitConfirmRequest,
  ExitDecision,
  ExternalChangedPush,
  ExternalFileContent,
  SessionBackup,
  SessionBackupMeta,
  ExternalSaveRequest,
  ExternalSaveResult,
  GlobalChord,
  GlobalShortcutStatus,
  IPC_CHANNELS,
  LlmCapabilities,
  LlmConnectionTest,
  LlmDebugEntry,
  LlmEndpoint,
  LogEntry,
  McpClientServerStatus,
  McpKeyChange,
  McpStatus,
  McpWriteRequest,
  ToolApprovalRequest,
  OpenDocsReply,
  OpenDocsRequest,
  NoteSaveRequest,
  NoteSaveResult,
  OpenRequest,
  PdfExportRequest,
  NewWorkspaceRequest,
  NewWorkspaceResult,
  WorkspacePatch,
  WorkspaceFolderInfo,
  WorkspaceRemoteCheck,
  WorkspaceState,
  WorkspaceAddRemoteResult,
  PluginIpcEventPayload,
  PluginInstallResult,
  NewPluginLook,
  OfferedPluginsView,
  NewPluginProgress,
  NewPluginResult,
  PluginInService,
  PluginListing,
  PluginUninstallResult,
  CommentsLeftEvent,
  ReviewChangedEvent,
  SpellCheckResult,
  PlantUmlRender,
  BudgetChange,
  BudgetsView,
  ServiceControlReply,
  ServiceControlRequest,
  ServicePrefs,
  ServicePrefsReply,
  ServiceStatusReply,
  TurnAttachment,
  TurnSelectionFile,
  AdmittedAttachments,
  ChatAnnotations,
  ChatCut,
  ChatNoteConversation,
  ConversationMeta,
  ConversationPrivacy,
  TurnRequest,
  TurnResult,
  TurnSinkEvent,
  PlantUmlStatus,
  SystemClipboardOutcome,
  DictationOutcome,
  MicrophoneAccess,
  VaultEntryRef,
  SpellLanguage,
  StartupProgressReport,
  TagVocabularyPayload,
  UpdateStatus,
  LiveAction,
  LiveRunError,
  LiveBuildsStatus,
  NoteHistoryEntry,
  ChangeStepsAt,
  SkillInTab,
  SkillPlace,
  SkillPressOutcome,
  SkillView,
  UndoOutcome,
  UndoRequest,
  RenameLinksPreview,
  RenameLinksRequest,
  RenameLinksOutcome,
  RenameLinksProgress,
  ResizeSide,
  VaultChangedPush,
  VaultRenameOutcome,
  VaultFileContent,
  VaultFileEntry,
  VaultRegistration,
  VaultStatus,
} from '../shared/ipc-api';
import type { OwnVersionsView } from '../shared/own-versions';
import type { AppliedOps, SidecarOp } from '../shared/review';

/**
 * The only thing the renderer ever gets: this typed object. No
 * `ipcRenderer` reference, no Node globals -- see
 * docs/09_architecture_decisions/0001-electron-process-split-contextbridge.md.
 */
const dreyApi: DreyApi = {
  getAppInfo: () => ipcRenderer.invoke(IPC_CHANNELS.getAppInfo),
  minimizeWindow: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.windowMinimize),
  toggleMaximizeWindow: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.windowToggleMaximize),
  closeWindow: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.windowClose),
  focusWindow: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.windowFocus),
  onExitConfirmRequest: (listener: (request: ExitConfirmRequest) => void): (() => void) => {
    // Forward only the payload, never the IpcRendererEvent (ADR-0001).
    const wrapped = (_event: IpcRendererEvent, request: ExitConfirmRequest): void =>
      listener(request);
    ipcRenderer.on(IPC_CHANNELS.exitConfirmRequest, wrapped);
    // Tells the exit bridge that this page can answer. Until then a close
    // asks nobody and goes through.
    void ipcRenderer.invoke(IPC_CHANNELS.exitListenerReady);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.exitConfirmRequest, wrapped);
  },
  resolveExitConfirm: (id: number, decision: ExitDecision): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.exitDecision, id, decision),
  onSessionStoreNow: (listener: () => void): (() => void) => {
    const wrapped = (): void => listener();
    ipcRenderer.on(IPC_CHANNELS.sessionStoreNow, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.sessionStoreNow, wrapped);
  },
  saveDraftNote: (request: DraftSaveRequest): Promise<NoteSaveResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.draftSave, request),
  isWindowMaximized: (): Promise<boolean> => ipcRenderer.invoke(IPC_CHANNELS.windowIsMaximized),
  onWindowMaximizeChange: (listener: (maximized: boolean) => void): (() => void) => {
    // Forward only the payload, never the IpcRendererEvent (ADR-0001).
    const wrapped = (_event: IpcRendererEvent, maximized: boolean): void => listener(maximized);
    ipcRenderer.on(IPC_CHANNELS.windowMaximizeChanged, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.windowMaximizeChanged, wrapped);
  },
  toggleFullScreen: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.windowToggleFullScreen),
  isWindowFullScreen: (): Promise<boolean> => ipcRenderer.invoke(IPC_CHANNELS.windowIsFullScreen),
  onWindowFullScreenChange: (listener: (fullScreen: boolean) => void): (() => void) => {
    // Forward only the payload, never the IpcRendererEvent (ADR-0001).
    const wrapped = (_event: IpcRendererEvent, fullScreen: boolean): void => listener(fullScreen);
    ipcRenderer.on(IPC_CHANNELS.windowFullScreenChanged, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.windowFullScreenChanged, wrapped);
  },
  onWindowResizeSide: (listener: (side: ResizeSide) => void): (() => void) => {
    // Forward only the payload, never the IpcRendererEvent (ADR-0001).
    const wrapped = (_event: IpcRendererEvent, side: ResizeSide): void => listener(side);
    ipcRenderer.on(IPC_CHANNELS.windowResizeSide, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.windowResizeSide, wrapped);
  },
  execEditCommand: (command: EditCommand): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.editExec, command),
  setUiZoomFactor: (factor: number): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.uiSetZoom, factor),
  openExternal: (url: string): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.openExternal, url),
  openLocalDocument: (href: string): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.openLocalDocument, href),
  pathForFile: (file: File): string => webUtils.getPathForFile(file),
  logMessage: (entry: LogEntry): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.appLog, entry),
  // Startup splash (milestone 62): plain sends, no reply is needed.
  reportStartupProgress: (report: StartupProgressReport): void => {
    ipcRenderer.send(IPC_CHANNELS.startupProgress, report);
  },
  reportStartupReady: (): void => {
    ipcRenderer.send(IPC_CHANNELS.startupReady);
  },
  getActiveVault: () => ipcRenderer.invoke(IPC_CHANNELS.vaultGetActive),
  // Vault registry (ADR-0051).
  listVaults: (): Promise<VaultStatus[]> => ipcRenderer.invoke(IPC_CHANNELS.vaultList),
  getActiveVaultId: () => ipcRenderer.invoke(IPC_CHANNELS.vaultGetActiveId),
  addVault: () => ipcRenderer.invoke(IPC_CHANNELS.vaultAdd),
  removeVault: (vaultId: string): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.vaultRemove, vaultId),
  renameVault: (vaultId: string, name: string): Promise<VaultRegistration> =>
    ipcRenderer.invoke(IPC_CHANNELS.vaultRenameVault, vaultId, name),
  setActiveVault: (vaultId: string): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.vaultSetActive, vaultId),
  revealVaultFolder: (vaultId: string): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.vaultRevealFolder, vaultId),
  revealVaultPath: (relativePath: string, vaultId: string): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.vaultRevealPath, relativePath, vaultId),
  openVaultFolderInTerminal: (dirRelativePath: string, vaultId: string): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.vaultOpenInTerminal, dirRelativePath, vaultId),
  openVaultFileExternally: (relativePath: string, vaultId?: string): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.vaultOpenExternally, relativePath, vaultId),
  listVaultFiles: (vaultId?: string): Promise<VaultFileEntry[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.vaultListFiles, vaultId),
  readVaultFile: (relativePath: string, vaultId?: string): Promise<VaultFileContent> =>
    ipcRenderer.invoke(IPC_CHANNELS.vaultReadFile, relativePath, vaultId),
  readVaultFileIfPresent: (relativePath: string, vaultId?: string): Promise<VaultFileContent | null> =>
    ipcRenderer.invoke(IPC_CHANNELS.vaultReadFileIfPresent, relativePath, vaultId),
  writeVaultFile: (
    relativePath: string,
    content: string,
    vaultId?: string,
    opts?: { announce?: boolean; baseModifiedMs?: number },
  ): Promise<number> =>
    ipcRenderer.invoke(IPC_CHANNELS.vaultWriteFile, relativePath, content, vaultId, opts),
  readVaultBinary: (relativePath: string, vaultId?: string): Promise<Uint8Array> =>
    ipcRenderer.invoke(IPC_CHANNELS.vaultReadBinary, relativePath, vaultId),
  writeVaultBinary: (
    relativePath: string,
    bytes: Uint8Array,
    vaultId?: string,
    opts?: { announce?: boolean; replaces?: Uint8Array },
  ): Promise<number> =>
    ipcRenderer.invoke(IPC_CHANNELS.vaultWriteBinary, relativePath, bytes, vaultId, opts),
  saveVaultAsset: (
    bytes: Uint8Array,
    ext: string,
    noteRelPath: string,
    vaultId?: string,
    preferredName?: string,
  ): Promise<string> =>
    ipcRenderer.invoke(IPC_CHANNELS.vaultSaveAsset, bytes, ext, noteRelPath, vaultId, preferredName),
  saveVaultAssetFromUrl: (url: string, noteRelPath: string, vaultId?: string): Promise<string> =>
    ipcRenderer.invoke(IPC_CHANNELS.vaultSaveAssetFromUrl, url, noteRelPath, vaultId),
  createVaultFile: (relativePath: string, vaultId?: string): Promise<string> =>
    ipcRenderer.invoke(IPC_CHANNELS.vaultCreateFile, relativePath, vaultId),
  createVaultDirectory: (relativePath: string, vaultId?: string): Promise<string> =>
    ipcRenderer.invoke(IPC_CHANNELS.vaultCreateDirectory, relativePath, vaultId),
  renameVaultEntry: (
    fromRelativePath: string,
    toRelativePath: string,
    fromVaultId?: string,
    toVaultId?: string,
  ): Promise<VaultRenameOutcome> =>
    ipcRenderer.invoke(IPC_CHANNELS.vaultRename, fromRelativePath, toRelativePath, fromVaultId, toVaultId),
  previewVaultRename: (request: RenameLinksRequest): Promise<RenameLinksPreview> =>
    ipcRenderer.invoke(IPC_CHANNELS.vaultRenamePreview, request),
  renameVaultEntryWithLinks: (request: RenameLinksRequest): Promise<RenameLinksOutcome> =>
    ipcRenderer.invoke(IPC_CHANNELS.vaultRenameWithLinks, request),
  onVaultRenameProgress: (listener: (progress: RenameLinksProgress) => void): (() => void) => {
    const wrapped = (_event: IpcRendererEvent, progress: RenameLinksProgress): void => listener(progress);
    ipcRenderer.on(IPC_CHANNELS.vaultRenameProgress, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.vaultRenameProgress, wrapped);
  },
  cancelVaultRename: (opId: string): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.vaultRenameCancel, opId),
  copyVaultEntry: (
    sourceRelativePath: string,
    destDirRelativePath: string,
    sourceVaultId?: string,
    destVaultId?: string,
  ): Promise<string> =>
    ipcRenderer.invoke(IPC_CHANNELS.vaultCopy, sourceRelativePath, destDirRelativePath, sourceVaultId, destVaultId),
  duplicateVaultEntry: (sourceRelativePath: string, vaultId?: string): Promise<string> =>
    ipcRenderer.invoke(IPC_CHANNELS.vaultDuplicate, sourceRelativePath, vaultId),
  deleteVaultEntries: (
    relativePaths: string[],
    vaultId?: string,
    opts?: { trash?: boolean },
  ): Promise<string[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.vaultDeleteMany, relativePaths, vaultId, opts),
  pickSavePath: (suggestedName: string, vaultId?: string): Promise<string | null> =>
    ipcRenderer.invoke(IPC_CHANNELS.vaultPickSavePath, suggestedName, vaultId),
  exportNotePdf: (request: PdfExportRequest): Promise<string | null> =>
    ipcRenderer.invoke(IPC_CHANNELS.exportNotePdf, request),
  isOpenToModels: (relativePath: string, vaultId: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC_CHANNELS.isOpenToModels, relativePath, vaultId),
  buildDailyNoteContent: (date: string): Promise<string> =>
    ipcRenderer.invoke(IPC_CHANNELS.dailyBuildContent, date),
  saveNote: (request: NoteSaveRequest): Promise<NoteSaveResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.noteSave, request),
  searchVocabulary: (): Promise<TagVocabularyPayload> =>
    ipcRenderer.invoke(IPC_CHANNELS.searchVocabulary),
  onSearchChanged: (listener: () => void): (() => void) => {
    // Forward only the signal (no payload), never the IpcRendererEvent.
    const wrapped = (): void => listener();
    ipcRenderer.on(IPC_CHANNELS.searchChanged, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.searchChanged, wrapped);
  },
  topicPage: (topic) => ipcRenderer.invoke(IPC_CHANNELS.topicPage, topic),
  topicState: (topic) => ipcRenderer.invoke(IPC_CHANNELS.topicState, topic),
  topicMonth: (request) => ipcRenderer.invoke(IPC_CHANNELS.topicMonth, request),
  topicWrite: (topic, text) => ipcRenderer.invoke(IPC_CHANNELS.topicWrite, topic, text),
  topicSetDone: (task, done) => ipcRenderer.invoke(IPC_CHANNELS.topicSetDone, task, done),
  getConfig: (): Promise<AppConfig> => ipcRenderer.invoke(IPC_CHANNELS.configGet),
  changeConfig: (change: ConfigChange): Promise<AppConfig> =>
    ipcRenderer.invoke(IPC_CHANNELS.configChange, change),
  onConfigChanged: (listener: () => void): (() => void) => {
    const wrapped = (): void => listener();
    ipcRenderer.on(IPC_CHANNELS.configChanged, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.configChanged, wrapped);
  },
  getCaptureHotkeyStatus: (): Promise<CaptureHotkeyStatus> =>
    ipcRenderer.invoke(IPC_CHANNELS.captureHotkeyStatus),
  syncGlobalShortcuts: (chords: readonly GlobalChord[]): Promise<GlobalShortcutStatus[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.globalShortcutsSync, chords),
  listLlmModels: (override?: LlmEndpoint): Promise<string[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.llmListModels, override),
  testLlmConnection: (override?: LlmEndpoint): Promise<LlmConnectionTest> =>
    ipcRenderer.invoke(IPC_CHANNELS.llmTestConnection, override),
  profileParts: () => ipcRenderer.invoke(IPC_CHANNELS.profileParts),
  profileNoEffort: (id) => ipcRenderer.invoke(IPC_CHANNELS.profileNoEffort, id),
  listModelSources: () => ipcRenderer.invoke(IPC_CHANNELS.llmModelSources),
  getLlmDebugLog: (): Promise<LlmDebugEntry[]> => ipcRenderer.invoke(IPC_CHANNELS.llmDebugList),
  clearLlmDebugLog: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.llmDebugClear),
  onLlmDebugEntry: (listener: (entry: LlmDebugEntry) => void): (() => void) => {
    // Same rule as onOpenDailyNote: forward only the payload, never the
    // IpcRendererEvent or ipcRenderer itself (ADR-0001).
    const wrapped = (_event: IpcRendererEvent, entry: LlmDebugEntry): void => listener(entry);
    ipcRenderer.on(IPC_CHANNELS.llmDebugEntry, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.llmDebugEntry, wrapped);
  },
  onLlmCapabilitiesChanged: (listener: (capabilities: LlmCapabilities) => void): (() => void) => {
    // Same rule as onLlmDebugEntry: payload only (ADR-0001).
    const wrapped = (_event: IpcRendererEvent, caps: LlmCapabilities): void => listener(caps);
    ipcRenderer.on(IPC_CHANNELS.llmCapabilitiesChanged, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.llmCapabilitiesChanged, wrapped);
  },
  cancelLlmTask: (taskId: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC_CHANNELS.llmCancel, taskId),
  checkSpelling: (words: string[], language?: string): Promise<SpellCheckResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.spellCheck, words, language),
  suggestSpelling: (word: string, language?: string): Promise<string[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.spellSuggest, word, language),
  listSpellLanguages: (): Promise<SpellLanguage[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.spellLanguages),
  addSpellDictionary: (): Promise<CustomDictionary | null> =>
    ipcRenderer.invoke(IPC_CHANNELS.spellAddDictionary),
  addSpellWord: (word: string, target: 'language' | 'personal', language?: string): Promise<AppConfig> =>
    ipcRenderer.invoke(IPC_CHANNELS.spellAddWord, word, target, language),
  serviceStatus: (): Promise<ServiceStatusReply> => ipcRenderer.invoke(IPC_CHANNELS.serviceStatus),
  servicePrefs: (): Promise<ServicePrefs> => ipcRenderer.invoke(IPC_CHANNELS.servicePrefs),
  setServicePrefs: (change: Partial<ServicePrefs>): Promise<ServicePrefsReply> => ipcRenderer.invoke(IPC_CHANNELS.servicePrefsSet, change),
  controlService: (request: ServiceControlRequest): Promise<ServiceControlReply> => ipcRenderer.invoke(IPC_CHANNELS.serviceControl, request),
  openServiceLogs: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.serviceLogs),
  budgets: (): Promise<BudgetsView> => ipcRenderer.invoke(IPC_CHANNELS.budgetList),
  setBudget: (change: BudgetChange): Promise<BudgetsView> => ipcRenderer.invoke(IPC_CHANNELS.budgetSet, change),
  onBudgetsChanged: (listener: () => void): (() => void) => {
    const wrapped = (): void => listener();
    ipcRenderer.on(IPC_CHANNELS.budgetChanged, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.budgetChanged, wrapped);
  },
  renderPlantUml: (requestId: string, source: string): Promise<PlantUmlRender> =>
    ipcRenderer.invoke(IPC_CHANNELS.plantumlRender, requestId, source),
  cancelPlantUml: (requestId: string): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.plantumlCancel, requestId),
  plantUmlStatus: (): Promise<PlantUmlStatus> => ipcRenderer.invoke(IPC_CHANNELS.plantumlStatus),
  pickPlantUmlFile: (which: 'jar' | 'java'): Promise<string | null> => ipcRenderer.invoke(IPC_CHANNELS.plantumlPick, which),
  copyEntriesToSystemClipboard: (entries: readonly VaultEntryRef[]): Promise<SystemClipboardOutcome> =>
    ipcRenderer.invoke(IPC_CHANNELS.clipboardCopyEntries, entries),
  allowMicrophone: (open: boolean): Promise<MicrophoneAccess> => ipcRenderer.invoke(IPC_CHANNELS.dictationMicrophone, open),
  startDictation: (): Promise<DictationOutcome> => ipcRenderer.invoke(IPC_CHANNELS.dictationStart),
  conversationTurn: (responderId: string, turn: TurnRequest, caller?: string): Promise<TurnResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.conversationTurn, responderId, turn, caller),
  conversationCancel: (turnId: string): Promise<boolean> => ipcRenderer.invoke(IPC_CHANNELS.conversationCancel, turnId),
  conversationAdmit: (attachments: readonly TurnAttachment[], selections?: readonly TurnSelectionFile[]): Promise<AdmittedAttachments> =>
    ipcRenderer.invoke(IPC_CHANNELS.conversationAdmit, attachments, selections ?? []),
  conversationPrivacy: (targetId: string, chatId: string): Promise<ConversationPrivacy> =>
    ipcRenderer.invoke(IPC_CHANNELS.conversationPrivacy, targetId, chatId),
  conversationChatsList: (): Promise<ConversationMeta[]> => ipcRenderer.invoke(IPC_CHANNELS.conversationChatsList),
  conversationChatsRead: (id: string): Promise<ChatNoteConversation> => ipcRenderer.invoke(IPC_CHANNELS.conversationChatsRead, id),
  conversationChatsTruncate: (id: string, turnIndex: number, shown: readonly string[]): Promise<ChatCut> =>
    ipcRenderer.invoke(IPC_CHANNELS.conversationChatsTruncate, id, turnIndex, shown),
  conversationChatsAnnotations: (responderId: string, id: string): Promise<ChatAnnotations | null> =>
    ipcRenderer.invoke(IPC_CHANNELS.conversationChatsAnnotations, responderId, id),
  onConversationSink: (listener: (event: TurnSinkEvent) => void): (() => void) => {
    // Same rule as onLlmDebugEntry: payload only (ADR-0001).
    const wrapped = (_event: IpcRendererEvent, event: TurnSinkEvent): void => listener(event);
    ipcRenderer.on(IPC_CHANNELS.conversationSink, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.conversationSink, wrapped);
  },
  onOpenDailyNote: (listener: (relativePath: string, vaultId: string) => void): (() => void) => {
    // The wrapper drops the IpcRendererEvent and forwards only the path --
    // the renderer must never get a handle to the event or to ipcRenderer
    // (ADR-0001).
    const wrapped = (_event: IpcRendererEvent, relativePath: string, vaultId: string): void =>
      listener(relativePath, vaultId);
    ipcRenderer.on(IPC_CHANNELS.dailyOpen, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.dailyOpen, wrapped);
  },
  onGlobalShortcut: (listener: (id: string) => void): (() => void) => {
    // Same rule as onOpenDailyNote: forward only the command id, never
    // the IpcRendererEvent or ipcRenderer itself (ADR-0001).
    const wrapped = (_event: IpcRendererEvent, id: string): void => listener(id);
    ipcRenderer.on(IPC_CHANNELS.globalShortcutPress, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.globalShortcutPress, wrapped);
  },
  takePendingOpenRequests: (): Promise<OpenRequest[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.externalTakePending),
  onOpenRequest: (listener: (requests: OpenRequest[]) => void): (() => void) => {
    // Payload only, never the IpcRendererEvent (ADR-0001).
    const wrapped = (_event: IpcRendererEvent, requests: OpenRequest[]): void =>
      listener(requests);
    ipcRenderer.on(IPC_CHANNELS.externalOpenRequest, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.externalOpenRequest, wrapped);
  },
  readExternalFile: (absolutePath: string): Promise<ExternalFileContent> =>
    ipcRenderer.invoke(IPC_CHANNELS.externalRead, absolutePath),
  onExternalFilesChanged: (listener: (push: ExternalChangedPush) => void): (() => void) => {
    // Payload only, never the IpcRendererEvent (ADR-0001).
    const wrapped = (_event: IpcRendererEvent, push: ExternalChangedPush): void => listener(push);
    ipcRenderer.on(IPC_CHANNELS.externalChanged, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.externalChanged, wrapped);
  },
  saveExternalFile: (request: ExternalSaveRequest): Promise<ExternalSaveResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.externalSave, request),
  getWorkspaces: (): Promise<WorkspaceState> => ipcRenderer.invoke(IPC_CHANNELS.workspaceGet),
  createWorkspace: (request: NewWorkspaceRequest): Promise<NewWorkspaceResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.workspaceCreate, request),
  openWorkspaceFolder: (mainFolder: string): Promise<NewWorkspaceResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.workspaceOpenFolder, mainFolder),
  updateWorkspace: (id: string, patch: WorkspacePatch): Promise<WorkspaceState> =>
    ipcRenderer.invoke(IPC_CHANNELS.workspaceUpdate, id, patch),
  addWorkspaceSource: (id: string, folder?: string, readOnly?: boolean): Promise<WorkspaceState> =>
    ipcRenderer.invoke(IPC_CHANNELS.workspaceAddSource, id, folder, readOnly),
  setWorkspaceSourceReadOnly: (id: string, name: string, readOnly: boolean): Promise<WorkspaceState> =>
    ipcRenderer.invoke(IPC_CHANNELS.workspaceSetReadOnly, id, name, readOnly),
  removeWorkspaceSource: (id: string, name: string): Promise<WorkspaceState> =>
    ipcRenderer.invoke(IPC_CHANNELS.workspaceRemoveSource, id, name),
  locateWorkspaceSource: (id: string, vaultId: string): Promise<WorkspaceState> =>
    ipcRenderer.invoke(IPC_CHANNELS.workspaceLocate, id, vaultId),
  switchWorkspace: (id: string): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.workspaceSwitch, id),
  forgetWorkspace: (id: string): Promise<WorkspaceState> => ipcRenderer.invoke(IPC_CHANNELS.workspaceForget, id),
  pickWorkspaceFolder: (title: string): Promise<string | null> => ipcRenderer.invoke(IPC_CHANNELS.workspacePickFolder, title),
  inspectWorkspaceFolder: (folder: string): Promise<WorkspaceFolderInfo> => ipcRenderer.invoke(IPC_CHANNELS.workspaceInspectFolder, folder),
  openWorkspaceDefinition: (id: string): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.workspaceOpenDefinition, id),
  setWorkspaceDefinitionIn: (id: string, where: string): Promise<WorkspaceState> =>
    ipcRenderer.invoke(IPC_CHANNELS.workspaceSetDefinitionIn, id, where),
  setNotesFolder: (folder: string | null): Promise<WorkspaceState> => ipcRenderer.invoke(IPC_CHANNELS.workspaceSetNotes, folder),
  setNewWorkspacesIn: (folder: string): Promise<WorkspaceState> => ipcRenderer.invoke(IPC_CHANNELS.workspaceSetNewIn, folder),
  checkWorkspaceRemote: (url: string): Promise<WorkspaceRemoteCheck> => ipcRenderer.invoke(IPC_CHANNELS.workspaceCheckRemote, url),
  cancelWorkspaceRemoteCheck: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.workspaceCancelCheck),
  addWorkspaceClone: (id: string, url: string): Promise<WorkspaceState> => ipcRenderer.invoke(IPC_CHANNELS.workspaceAddClone, id, url),
  addWorkspaceRemote: (id: string, name: string, url: string): Promise<WorkspaceAddRemoteResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.workspaceAddRemote, id, name, url),
  listWorkspaceBranches: (folderOrUrl: string): Promise<readonly string[]> => ipcRenderer.invoke(IPC_CHANNELS.workspaceBranches, folderOrUrl),
  setWorkspaceBranch: (id: string, name: string, branch: string): Promise<WorkspaceAddRemoteResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.workspaceSetBranch, id, name, branch),
  makeWorkspaceFirstCommit: (id: string, name: string): Promise<WorkspaceAddRemoteResult> => ipcRenderer.invoke(IPC_CHANNELS.workspaceFirstCommit, id, name),
  cloneWorkspaceSource: (id: string, name: string): Promise<WorkspaceState> => ipcRenderer.invoke(IPC_CHANNELS.workspaceClone, id, name),
  cloneMissingWorkspaceSources: (id: string): Promise<WorkspaceState> => ipcRenderer.invoke(IPC_CHANNELS.workspaceCloneMissing, id),
  cancelWorkspaceClone: (id: string, name: string): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.workspaceCancelClone, id, name),
  onWorkspaceChanged: (listener: (state: WorkspaceState) => void): (() => void) => {
    const wrapped = (_event: IpcRendererEvent, state: WorkspaceState): void => listener(state);
    ipcRenderer.on(IPC_CHANNELS.workspaceChanged, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.workspaceChanged, wrapped);
  },
  onOpenWorkspace: (listener: (id: string) => void): (() => void) => {
    const wrapped = (_event: IpcRendererEvent, id: string): void => listener(id);
    ipcRenderer.on(IPC_CHANNELS.workspaceOpen, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.workspaceOpen, wrapped);
  },
  getMcpStatus: (): Promise<McpStatus> => ipcRenderer.invoke(IPC_CHANNELS.mcpStatus),
  changeMcpKey: (change: McpKeyChange): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.mcpKey, change),
  onMcpWriteRequest: (listener: (request: McpWriteRequest) => void): (() => void) => {
    const wrapped = (_event: IpcRendererEvent, request: McpWriteRequest): void => listener(request);
    ipcRenderer.on(IPC_CHANNELS.mcpWriteRequest, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.mcpWriteRequest, wrapped);
  },
  onMcpWriteWithdrawn: (listener: (id: number) => void): (() => void) => {
    const wrapped = (_event: IpcRendererEvent, id: number): void => listener(id);
    ipcRenderer.on(IPC_CHANNELS.mcpWriteWithdrawn, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.mcpWriteWithdrawn, wrapped);
  },
  resolveMcpWrite: (id: number, approved: boolean): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.mcpWriteDecision, id, approved),
  mcpWriteShown: (id: number): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.mcpWriteShown, id),
  getToolsStatus: (): Promise<McpClientServerStatus[]> => ipcRenderer.invoke(IPC_CHANNELS.toolsStatus),
  clearWebTabs: (): Promise<boolean> => ipcRenderer.invoke(IPC_CHANNELS.webTabsClear),
  getBlockedSites: (): Promise<BlockedSitesState> => ipcRenderer.invoke(IPC_CHANNELS.blockedSitesState),
  openBlockedSites: (): Promise<boolean> => ipcRenderer.invoke(IPC_CHANNELS.blockedSitesOpen),
  reconnectToolServer: (id: string): Promise<McpClientServerStatus[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.toolsReconnect, id),
  onToolApprovalRequest: (listener: (request: ToolApprovalRequest) => void): (() => void) => {
    const wrapped = (_event: IpcRendererEvent, request: ToolApprovalRequest): void => listener(request);
    ipcRenderer.on(IPC_CHANNELS.toolsApprovalRequest, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.toolsApprovalRequest, wrapped);
  },
  onToolApprovalWithdrawn: (listener: (id: number) => void): (() => void) => {
    const wrapped = (_event: IpcRendererEvent, id: number): void => listener(id);
    ipcRenderer.on(IPC_CHANNELS.toolsApprovalWithdrawn, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.toolsApprovalWithdrawn, wrapped);
  },
  resolveToolApproval: (id: number, approved: boolean): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.toolsApprovalDecision, id, approved),
  toolApprovalShown: (id: number): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.toolsApprovalShown, id),
  onOpenDocsRequest: (listener: (request: OpenDocsRequest) => void): (() => void) => {
    const wrapped = (_event: IpcRendererEvent, request: OpenDocsRequest): void => listener(request);
    ipcRenderer.on(IPC_CHANNELS.openDocsRequest, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.openDocsRequest, wrapped);
  },
  replyOpenDocs: (id: number, reply: OpenDocsReply): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.openDocsReply, id, reply),
  onVaultChanged: (listener: (push: VaultChangedPush) => void): (() => void) => {
    // Forward only the payload, never the IpcRendererEvent (ADR-0001).
    const wrapped = (_event: IpcRendererEvent, push: VaultChangedPush): void => listener(push);
    ipcRenderer.on(IPC_CHANNELS.vaultChanged, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.vaultChanged, wrapped);
  },
  refreshVault: (force?: boolean): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.vaultRefresh, force === true),
  // Local note history (ADR-0060).
  listNoteHistory: (relativePath: string, vaultId?: string): Promise<NoteHistoryEntry[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.historyList, relativePath, vaultId),
  readNoteHistory: (relativePath: string, entryId: string, vaultId?: string): Promise<string | null> =>
    ipcRenderer.invoke(IPC_CHANNELS.historyRead, relativePath, entryId, vaultId),
  captureNoteHistory: (
    relativePath: string,
    content: string,
    origin: string,
    vaultId?: string,
  ): Promise<boolean> =>
    ipcRenderer.invoke(IPC_CHANNELS.historyCapture, relativePath, content, origin, vaultId),
  // The steps of a note: what a request changed in it.
  listChangeSteps: (at: ChangeStepsAt): Promise<readonly ChangeStep[]> => ipcRenderer.invoke(IPC_CHANNELS.changeStepsList, at),
  findChangeStep: (stepId: string): Promise<ChangeStepsAt | null> => ipcRenderer.invoke(IPC_CHANNELS.changeStepsFind, stepId),
  undoChangeSteps: (request: UndoRequest): Promise<UndoOutcome> => ipcRenderer.invoke(IPC_CHANNELS.changeStepsUndo, request),
  finishChangeSteps: (at: ChangeStepsAt, range: StepRange): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.changeStepsFinish, at, range),
  acceptProposed: (request: AcceptRequest): Promise<AcceptOutcome> => ipcRenderer.invoke(IPC_CHANNELS.changeStepsAccept, request),
  onChangeStepsChanged: (listener: (at: ChangeStepsAt) => void): (() => void) => {
    const wrapped = (_event: IpcRendererEvent, at: ChangeStepsAt): void => listener(at);
    ipcRenderer.on(IPC_CHANNELS.changeStepsChanged, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.changeStepsChanged, wrapped);
  },
  // The owner's skills. The press is his alone: main hears of it on this channel and no other way.
  listSkills: (): Promise<readonly SkillView[]> => ipcRenderer.invoke(IPC_CHANNELS.skillsList),
  skillInTab: (at: SkillPlace): Promise<SkillInTab | null> => ipcRenderer.invoke(IPC_CHANNELS.skillsInTab, at),
  useSkillVersion: (at: SkillPlace, seen: string): Promise<SkillPressOutcome> => ipcRenderer.invoke(IPC_CHANNELS.skillsUse, at, seen),
  setSkillByItself: (at: SkillPlace, byItself: boolean): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.skillsByItself, at, byItself),
  // The folders he connected. His agreement comes on this channel and no other way.
  pickAgentPlugin: (title: string): Promise<AgentPluginPick> => ipcRenderer.invoke(IPC_CHANNELS.agentPluginsPick, title),
  listAgentPlugins: (): Promise<readonly AgentPluginView[]> => ipcRenderer.invoke(IPC_CHANNELS.agentPluginsList),
  agreeToAgentPlugin: (folder: string, seen: string): Promise<AgentPluginOutcome> => ipcRenderer.invoke(IPC_CHANNELS.agentPluginsAgree, folder, seen),
  setAgentPluginEnabled: (name: string, enabled: boolean): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.agentPluginsEnabled, name, enabled),
  setAgentPluginApproval: (name: string, server: string, approval: ToolApprovalMode): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.agentPluginsApproval, name, server, approval),
  removeAgentPlugin: (name: string): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.agentPluginsRemove, name),
  onAgentPluginsChanged: (listener: () => void): (() => void) => {
    const wrapped = (): void => listener();
    ipcRenderer.on(IPC_CHANNELS.agentPluginsChanged, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.agentPluginsChanged, wrapped);
  },
  listMemory: (): Promise<readonly MemoryPagePart[]> => ipcRenderer.invoke(IPC_CHANNELS.memoryList),
  changeMemory: (line: MemoryPageRef, words: { readonly title?: string; readonly text: string }): Promise<MemoryPageReply> => ipcRenderer.invoke(IPC_CHANNELS.memoryChange, line, words),
  deleteMemory: (line: MemoryPageRef): Promise<MemoryPageReply> => ipcRenderer.invoke(IPC_CHANNELS.memoryDelete, line),
  restoreMemory: (line: MemoryPageRef): Promise<MemoryPageReply> => ipcRenderer.invoke(IPC_CHANNELS.memoryRestore, line),
  waitingMemory: (): Promise<readonly MemoryWaiting[]> => ipcRenderer.invoke(IPC_CHANNELS.memoryWaiting),
  settleMemory: (line: MemoryWaitingRef, keep: boolean): Promise<MemorySettled> => ipcRenderer.invoke(IPC_CHANNELS.memorySettle, line, keep),
  onMemoryChanged: (listener: () => void): (() => void) => {
    const wrapped = (): void => listener();
    ipcRenderer.on(IPC_CHANNELS.memoryChanged, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.memoryChanged, wrapped);
  },
  onSkillsChanged: (listener: () => void): (() => void) => {
    const wrapped = (): void => listener();
    ipcRenderer.on(IPC_CHANNELS.skillsChanged, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.skillsChanged, wrapped);
  },
  // Session history (ADR-0043).
  writeSessionBackup: (id: string, content: string, meta?: SessionBackupMeta): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.sessionWriteBackup, id, content, meta),
  readSessionBackup: (id: string): Promise<SessionBackup | null> =>
    ipcRenderer.invoke(IPC_CHANNELS.sessionReadBackup, id),
  listSessionBackups: (): Promise<string[]> => ipcRenderer.invoke(IPC_CHANNELS.sessionListBackups),
  deleteSessionBackups: (ids: string[]): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.sessionDeleteBackups, ids),
  // Plugin host (ADR-0044): the discovery report, what runs in Drey Service, and
  // the two generic primitives. Per-plugin surface lives behind the plugin
  // host services, not in this bridge.
  listPlugins: (): Promise<PluginListing[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.pluginList),
  pluginsInService: (): Promise<readonly PluginInService[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.pluginsInService),
  invokePlugin: (pluginId: string, method: string, payload?: unknown): Promise<unknown> =>
    ipcRenderer.invoke(IPC_CHANNELS.pluginInvoke, { pluginId, method, payload }),
  onPluginEvent: (listener: (event: PluginIpcEventPayload) => void): (() => void) => {
    // Forward only the payload, never the IpcRendererEvent (ADR-0001).
    const wrapped = (_event: IpcRendererEvent, payload: PluginIpcEventPayload): void =>
      listener(payload);
    ipcRenderer.on(IPC_CHANNELS.pluginEvent, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.pluginEvent, wrapped);
  },
  // Local plugin packages: install/remove a .zip the user picked.
  pickPluginPackage: (): Promise<string | null> =>
    ipcRenderer.invoke(IPC_CHANNELS.pluginPickPackage),
  installPluginPackage: (zipPath: string): Promise<PluginInstallResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.pluginInstallPackage, zipPath),
  uninstallPlugin: (pluginId: string): Promise<PluginUninstallResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.pluginUninstall, pluginId),
  isPluginChangePending: (): Promise<boolean> => ipcRenderer.invoke(IPC_CHANNELS.pluginChangePending),
  getOfferedPlugins: (): Promise<OfferedPluginsView> => ipcRenderer.invoke(IPC_CHANNELS.offeredPluginsGet),
  lookForOfferedPlugins: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.offeredPluginsLook),
  installOfferedPlugin: (id: string): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.offeredPluginsInstall, id),
  cancelOfferedPlugin: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.offeredPluginsCancel),
  onOfferedPluginsChanged: (listener: (view: OfferedPluginsView) => void): (() => void) => {
    const wrapped = (_event: IpcRendererEvent, view: OfferedPluginsView): void => listener(view);
    ipcRenderer.on(IPC_CHANNELS.offeredPluginsChanged, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.offeredPluginsChanged, wrapped);
  },
  lookAtNewPlugin: (name: string, parent: string | null): Promise<NewPluginLook> => ipcRenderer.invoke(IPC_CHANNELS.newPluginLook, name, parent),
  createPlugin: (name: string, parent: string | null): Promise<NewPluginResult> => ipcRenderer.invoke(IPC_CHANNELS.newPluginCreate, name, parent),
  stopNewPlugin: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.newPluginStop),
  onNewPluginProgress: (listener: (progress: NewPluginProgress) => void): (() => void) => {
    const wrapped = (_event: IpcRendererEvent, progress: NewPluginProgress): void => listener(progress);
    ipcRenderer.on(IPC_CHANNELS.newPluginProgress, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.newPluginProgress, wrapped);
  },
  relaunchApp: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.appRelaunch),
  // The update system (milestone 82, ADR-0074). Everything runs in main;
  // the renderer triggers and displays. The status push keeps Settings →
  // Updates and any future surface in step with the dialogs.
  getUpdateStatus: (): Promise<UpdateStatus> => ipcRenderer.invoke(IPC_CHANNELS.updateGetStatus),
  checkForUpdates: (): Promise<UpdateStatus> => ipcRenderer.invoke(IPC_CHANNELS.updateCheck),
  downloadUpdate: (): Promise<UpdateStatus> => ipcRenderer.invoke(IPC_CHANNELS.updateDownload),
  installUpdate: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.updateInstall),
  openReleasesPage: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.updateOpenReleases),
  getOwnVersions: (): Promise<OwnVersionsView | null> => ipcRenderer.invoke(IPC_CHANNELS.updateGetOwnVersions),
  acceptOwnVersion: (): Promise<OwnVersionsView | null> => ipcRenderer.invoke(IPC_CHANNELS.updateAcceptOwnVersion),
  goBackToOwnVersion: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.updateGoBack),
  onUpdateStatusChanged: (listener: (status: UpdateStatus) => void): (() => void) => {
    // Forward only the payload, never the IpcRendererEvent (ADR-0001).
    const wrapped = (_event: IpcRendererEvent, status: UpdateStatus): void => listener(status);
    ipcRenderer.on(IPC_CHANNELS.updateStatusChanged, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.updateStatusChanged, wrapped);
  },
  // Live builds (req-1012): main reads the live home and hands each switch to its launcher.
  getLiveBuilds: (fresh?: boolean): Promise<LiveBuildsStatus | null> => ipcRenderer.invoke(IPC_CHANNELS.liveGetStatus, fresh === true),
  runLiveAction: (action: LiveAction): Promise<{ ok: true } | { ok: false; error: LiveRunError }> =>
    ipcRenderer.invoke(IPC_CHANNELS.liveRunAction, action),
  // A note's MRSF review sidecar (ADR-0113).
  readReviewSidecar: (vaultId: string, notePath: string): Promise<string | null> =>
    ipcRenderer.invoke(IPC_CHANNELS.reviewRead, vaultId, notePath),
  changeReviewSidecar: (vaultId: string, notePath: string, ops: readonly SidecarOp[]): Promise<AppliedOps> =>
    ipcRenderer.invoke(IPC_CHANNELS.reviewChange, vaultId, notePath, ops),
  reviewAuthor: (): Promise<string> => ipcRenderer.invoke(IPC_CHANNELS.reviewAuthor),
  onReviewChanged: (listener: (event: ReviewChangedEvent) => void): (() => void) => {
    // Forward only the payload, never the IpcRendererEvent (ADR-0001).
    const wrapped = (_event: IpcRendererEvent, push: ReviewChangedEvent): void => listener(push);
    ipcRenderer.on(IPC_CHANNELS.reviewChanged, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.reviewChanged, wrapped);
  },
  onCommentsLeft: (listener: (event: CommentsLeftEvent) => void): (() => void) => {
    const wrapped = (_event: IpcRendererEvent, push: CommentsLeftEvent): void => listener(push);
    ipcRenderer.on(IPC_CHANNELS.commentsLeft, wrapped);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.commentsLeft, wrapped);
  },
};

contextBridge.exposeInMainWorld('dreyApi', dreyApi);
