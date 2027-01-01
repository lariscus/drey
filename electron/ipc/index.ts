/**
 * `electron/ipc/` -- the `ipcMain.handle` registrations, split by domain
 * (they were one 300-line function in `main.ts`). Each `register*Handlers`
 * takes exactly the collaborators its channels need; `registerIpcHandlers`
 * wires them from the composition root in `main.ts`.
 */
import { execFile } from 'node:child_process';
import { BrowserWindow, systemPreferences } from 'electron';
import { AppConfigStore } from '../app-config';
import { CaptureHotkey } from '../capture-hotkey';
import { GlobalShortcuts } from '../global-shortcuts';
import { DailyNoteManager } from '../daily-note';
import { ExternalFileGate } from '../external-open';
import type { ChangeSteps } from '../change-steps/change-steps';
import { registerChangeStepsHandlers } from './change-steps-handlers';
import type { AgentPlugins } from '../agent-plugins';
import type { MemoryPage } from '../memory';
import type { SkillShelf, SkillUsersRegistry } from '../skills';
import { registerAgentPluginsHandlers } from './agent-plugins-handlers';
import { registerMemoryHandlers } from './memory-handlers';
import { registerSkillsHandlers } from './skills-handlers';
import { NoteHistoryStore } from '../../packages/workspace/src/note-history/note-history-store';
import { LlmClient, LlmDebugLog, LlmTaskRegistry } from '../llm';
import { McpHttpTransport } from '../mcp';
import { McpClientManager } from '../mcp-client';
import { NoteManager } from '../note-manager';
import { PluginHost, PluginInstaller } from '../plugin-host';
import type { PluginProjects } from '../plugin-projects';
import type { OfferedPlugins } from '../offered-plugins';
import { registerOfferedPluginHandlers } from './offered-plugin-handlers';
import { registerPluginProjectHandlers } from './plugin-project-handlers';
import { SessionBackupStore } from '../session';
import { SpellcheckService } from '../spellcheck';
import type { PagePermissions } from '../page-permissions';
import type { PlantUmlRenderer } from '../plantuml';
import { VaultManager } from '../vault-manager';
import type { SystemClipboardCopier } from '../system-clipboard';
import { registerClipboardHandlers } from './clipboard-handlers';
import { registerDictationHandlers } from './dictation-handlers';
import { registerAppHandlers } from './app-handlers';
import { registerConfigHandlers } from './config-handlers';
import { ExitBridge } from './exit-bridge';
import { registerExitHandlers } from './exit-handlers';
import { registerExternalHandlers } from './external-handlers';
import { type JudgeNote, registerExportHandlers } from './export-handlers';
import { registerLlmHandlers } from './llm-handlers';
import { registerProfileHandlers } from './profile-handlers';
import { registerMcpHandlers } from './mcp-handlers';
import { McpWriteBridge } from './mcp-write-bridge';
import { OpenDocsBridge } from './open-docs-bridge';
import { ToolApprovalBridge } from './tool-approval-bridge';
import { registerPluginHandlers } from './plugin-handlers';
import { registerQueryHandlers } from './query-handlers';
import { registerReviewHandlers } from './review-handlers';
import { registerSessionHandlers } from './session-handlers';
import { registerSpellHandlers } from './spell-handlers';
import { registerPlantUmlHandlers } from './plantuml-handlers';
import { registerBudgetHandlers } from './budget-handlers';
import { registerServiceHandlers } from './service-handlers';
import type { ModelSources } from '../plugin-models';
import type { DreyService } from '../service';
import type { BlockedSitesFile } from '../web-tabs/blocked-sites-file';
import type { WebTabs } from '../web-tabs/web-tabs';
import { registerConversationHandlers } from './conversation-handlers';
import type { ConversationChats, ConversationTurns, TurnProfiles } from '../conversation';
import type { BudgetService } from '../budget';
import { registerTopicHandlers, type TopicHandlerDeps } from './topic-handlers';
import { registerUpdateHandlers } from './update-handlers';
import { registerVaultHandlers } from './vault-handlers';
import { registerWorkspaceHandlers } from './workspace-handlers';
import type { WorkspaceManager } from '../workspace';
import type { ExternalVaultChanges } from '../vault-change-announcer';
import { UpdateService } from '../updater/update-service';

export type { JudgeNote } from './export-handlers';
export { McpWriteBridge } from './mcp-write-bridge';
export { ToolApprovalBridge } from './tool-approval-bridge';
export { OpenDocsBridge } from './open-docs-bridge';
export { ExitBridge } from './exit-bridge';

export interface IpcHandlerDeps extends Pick<TopicHandlerDeps, 'topicPages' | 'dayEntries'> {
  getMainWindow: () => BrowserWindow | null;
  /** What the pages may ask of Chromium: dictating opens the microphone for a while. */
  pagePermissions: PagePermissions;
  /** Quits through the exit prompt and runs the step once the window is closed. */
  /** Starts Drey again, through the ordinary quit with its questions. */
  restart: () => void;
  sessionBackups: SessionBackupStore;
  noteHistory: NoteHistoryStore;
  /** What requests changed in the notes, until Done or Undo. */
  changeSteps: ChangeSteps;
  /** The owner's skills and the versions he put into use. */
  skills: SkillShelf;
  skillUsers: SkillUsersRegistry;
  /** The folders he connected (ADR-0204). */
  agentPlugins: AgentPlugins;
  /** What Pia remembers, for the settings. */
  memoryPage: MemoryPage;
  vaultManager: VaultManager;
  /** The workspaces (ADR-0116, req-494). */
  workspaces: WorkspaceManager;
  dailyNotes: DailyNoteManager;
  noteManager: NoteManager;
  appConfig: AppConfigStore;
  llm: LlmClient;
  llmTasks: LlmTaskRegistry;
  llmDebug: LlmDebugLog;
  modelSources: ModelSources;
  /** The profile a turn runs with. */
  turnProfiles: TurnProfiles;
  spellcheck: SpellcheckService;
  /** The read point's verdict on a note. */
  judgeNote: JudgeNote;
  /** PlantUML through the installed jar (req-654c). */
  plantuml: PlantUmlRenderer;
  /** The month budget per API key (req-871). */
  budgets: BudgetService;
  /** Drey's side of Drey Service. */
  dreyService: DreyService;
  /** The responders' turns and their Stop (req-878, ADR-0133). */
  conversationTurns: ConversationTurns;
  /** The base's chat notes served to the window (req-945, ADR-0133). */
  conversationChats: ConversationChats;
  /** The Files panel's copy as a file list on the system clipboard (req-765). */
  systemClipboard: SystemClipboardCopier;
  mcpHttp: McpHttpTransport;
  mcpWriteBridge: McpWriteBridge;
  mcpClients: McpClientManager;
  webTabs: Pick<WebTabs, 'clear'>;
  blockedSites: Pick<BlockedSitesFile, 'state' | 'open'>;
  toolApprovalBridge: ToolApprovalBridge;
  openDocsBridge: OpenDocsBridge;
  syncMcpClients: () => void;
  exitBridge: ExitBridge;
  externalFiles: ExternalFileGate;
  stdioBridgePath: () => string;
  syncMcpHttp: () => Promise<void>;
  syncVaultWatcher: () => Promise<void>;
  syncWindowIcon: () => void;
  captureHotkey: CaptureHotkey;
  /** The system-wide chords of global plugin commands (SDK 1.37, req-75 W5a). */
  globalShortcuts: GlobalShortcuts;
  /** `force`: the owner asked to re-read every note (D-161 review). */
  fullVaultRefresh: (force?: boolean) => void;
  announceVaultChange: (changes: ExternalVaultChanges) => void;
  pluginHost: PluginHost;
  pluginInstaller: PluginInstaller;
  offeredPlugins: OfferedPlugins;
  pluginProjects: PluginProjects;
  updateService: UpdateService;
}

export function registerIpcHandlers(deps: IpcHandlerDeps): void {
  registerAppHandlers(deps.getMainWindow, deps.restart);
  registerExportHandlers(deps.getMainWindow, deps.vaultManager, deps.judgeNote);
  registerSessionHandlers(deps);
  registerVaultHandlers(deps);
  registerExitHandlers(deps);
  registerExternalHandlers(deps);
  registerWorkspaceHandlers(deps);
  registerQueryHandlers(deps);
  registerTopicHandlers(deps);
  registerLlmHandlers(deps);
  registerProfileHandlers(deps);
  registerConfigHandlers(deps);
  registerMcpHandlers(deps);
  registerSpellHandlers(deps);
  registerPlantUmlHandlers(deps);
  registerBudgetHandlers(deps);
  registerServiceHandlers(deps);
  registerConversationHandlers(deps);
  registerClipboardHandlers(deps);
  registerDictationHandlers({
    platform: process.platform,
    run: execFile,
    mainPage: () => deps.getMainWindow()?.webContents ?? null,
    listen: (on) => deps.pagePermissions.listen(on),
    systemAllows: () => process.platform !== 'win32' || !['denied', 'restricted'].includes(systemPreferences.getMediaAccessStatus('microphone')),
  });
  registerReviewHandlers(deps);
  registerChangeStepsHandlers(deps);
  registerSkillsHandlers(deps);
  registerAgentPluginsHandlers(deps);
  registerMemoryHandlers(deps);
  registerPluginHandlers(deps);
  registerOfferedPluginHandlers(deps);
  registerPluginProjectHandlers(deps);
  registerUpdateHandlers(deps);
}
export { restartThrough } from './app-handlers';
export { liveActionOf, registerLiveHandlers } from './live-handlers';
