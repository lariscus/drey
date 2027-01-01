/**
 * The base IPC channel names -- the one runtime value of the contract
 * (`shared/ipc-api.ts` is the barrel).
 */

/**
 * Channel names. Most are `ipcMain.handle` / `ipcRenderer.invoke` request
 * pairs; `dailyOpen` is the first main -> renderer push
 * (`webContents.send` / `ipcRenderer.on`) -- fired by the quick-capture
 * hotkey to tell the renderer which file to open.
 */
export const IPC_CHANNELS = {
  getAppInfo: 'app:get-info',
  windowMinimize: 'window:minimize',
  windowToggleMaximize: 'window:toggle-maximize',
  windowClose: 'window:close',
  exitConfirmRequest: 'exit:confirm-request',
  exitDecision: 'exit:decision',
  exitListenerReady: 'exit:listener-ready',
  windowIsMaximized: 'window:is-maximized',
  windowMaximizeChanged: 'window:maximize-changed',
  // The edge of the window the owner drags, pushed at every step of a resize (req-742); `none` when
  // the system resized the window.
  windowResizeSide: 'window:resize-side',
  windowToggleFullScreen: 'window:toggle-full-screen',
  windowIsFullScreen: 'window:is-fullscreen',
  windowFullScreenChanged: 'window:fullscreen-changed',
  windowFocus: 'window:focus',
  editExec: 'edit:exec',
  uiSetZoom: 'ui:set-zoom',
  openExternal: 'app:open-external',
  openLocalDocument: 'app:open-local-document',
  appLog: 'app:log',
  // Startup splash (milestone 62): renderer stage reports + the one-shot
  // "workspace ready" that triggers the hidden-until-ready handover.
  startupProgress: 'startup:progress',
  startupReady: 'startup:ready',
  vaultGetActive: 'vault:get-active',
  // Multi-vault registry (ADR-0051): the vaults the app knows about, one
  // native-picker add, registry-only remove, display-name rename, explicit
  // active switch, and a shell reveal of the folder. `vault:select` (the
  // old picker-overwrite switch) is gone -- switching is `set-active`.
  vaultList: 'vault:list',
  vaultAdd: 'vault:add',
  vaultRemove: 'vault:remove',
  vaultRenameVault: 'vault:rename-vault',
  vaultSetActive: 'vault:set-active',
  vaultRevealFolder: 'vault:reveal-folder',
  vaultRevealPath: 'vault:reveal-path',
  vaultOpenInTerminal: 'vault:open-in-terminal',
  vaultOpenExternally: 'vault:open-externally',
  vaultGetActiveId: 'vault:get-active-id',
  vaultListFiles: 'vault:list-files',
  vaultReadFile: 'vault:read-file',
  vaultReadFileIfPresent: 'vault:read-file-if-present',
  vaultWriteFile: 'vault:write-file',
  vaultWriteBinary: 'vault:write-binary',
  vaultReadBinary: 'vault:read-binary',
  vaultSaveAsset: 'vault:save-asset',
  vaultSaveAssetFromUrl: 'vault:save-asset-from-url',
  vaultCreateFile: 'vault:create-file',
  vaultCreateDirectory: 'vault:create-directory',
  vaultRename: 'vault:rename-entry',
  // Milestone 59 (ADR-0059): the rename that keeps links intact -- a
  // preview of the affected notes / attachments, and the rename that
  // carries the plan out.
  vaultRenamePreview: 'vault:rename-preview',
  vaultRenameWithLinks: 'vault:rename-with-links',
  // req-792: main -> renderer progress of a link-keeping rename, and its cancel.
  vaultRenameProgress: 'vault:rename-progress',
  vaultRenameCancel: 'vault:rename-cancel',
  vaultCopy: 'vault:copy-entry',
  vaultDuplicate: 'vault:duplicate-entry',
  vaultDeleteMany: 'vault:delete-many',
  vaultRefresh: 'vault:refresh',
  draftSave: 'draft:save',
  vaultPickSavePath: 'vault:pick-save-path',
  // The workspaces (ADR-0116, req-494): the definitions, sources, switching
  // (no conversion of plain vaults: the first workspace is made by hand).
  workspaceGet: 'workspace:get',
  workspaceCreate: 'workspace:create',
  workspaceOpenFolder: 'workspace:open-folder',
  workspaceUpdate: 'workspace:update',
  workspaceAddSource: 'workspace:add-source',
  workspaceSetReadOnly: 'workspace:set-read-only',
  workspaceRemoveSource: 'workspace:remove-source',
  workspaceLocate: 'workspace:locate',
  workspaceSwitch: 'workspace:switch',
  workspaceForget: 'workspace:forget',
  workspacePickFolder: 'workspace:pick-folder',
  workspaceInspectFolder: 'workspace:inspect-folder',
  workspaceOpenDefinition: 'workspace:open-definition',
  workspaceSetDefinitionIn: 'workspace:set-definition-in',
  workspaceSetNewIn: 'workspace:set-new-in',
  workspaceSetNotes: 'workspace:set-notes',
  workspaceCheckRemote: 'workspace:check-remote',
  workspaceCancelCheck: 'workspace:cancel-check',
  workspaceAddClone: 'workspace:add-clone',
  workspaceAddRemote: 'workspace:add-remote',
  workspaceBranches: 'workspace:branches',
  workspaceSetBranch: 'workspace:set-branch',
  workspaceFirstCommit: 'workspace:first-commit',
  workspaceClone: 'workspace:clone',
  workspaceCloneMissing: 'workspace:clone-missing',
  workspaceCancelClone: 'workspace:cancel-clone',
  workspaceChanged: 'workspace:changed',
  workspaceOpen: 'workspace:open',
  dailyOpen: 'daily:open',
  // Files the OS hands to Drey (Explorer "Open with" / default program,
  // ADR-0054). `external:take-pending` is the renderer's cold-start PULL of
  // whatever the launch argv carried; `external:open-request` is the PUSH for
  // every later launch (`second-instance`); `external:read` reads one file
  // main itself collected from the OS -- never an arbitrary renderer path;
  // `external:save` saves back to exactly such a path, guarded (req-725; it
  // replaced `external:write`, so a stale main fails loudly).
  // `external:changed` is the push of files outside every vault that a plugin
  // reports as rewritten (D-308: the engine's ticket writes).
  externalTakePending: 'external:take-pending',
  externalRead: 'external:read',
  externalSave: 'external:save',
  externalOpenRequest: 'external:open-request',
  externalChanged: 'external:changed',
  dailyBuildContent: 'daily:build-content',
  noteSave: 'note:save',
  exportNotePdf: 'export:note-pdf',
  isOpenToModels: 'note:is-open-to-models',
  // Tag vocabulary + prefix styles over the section-search provider (the
  // tags plugin registers it; ADR-0017/ADR-0044). `search:vocabulary` is a
  // request the base renderer makes; it degrades to an empty payload when
  // no provider is registered. `search:changed` is the main -> renderer
  // push fired whenever the provider or its index changed.
  searchVocabulary: 'search:vocabulary',
  searchChanged: 'search:changed',
  // The topic page: its notes, what is written on it, its tasks.
  topicPage: 'topic:page',
  topicState: 'topic:state',
  topicMonth: 'topic:month',
  topicWrite: 'topic:write',
  topicSetDone: 'topic:set-done',
  configGet: 'config:get',
  configChange: 'config:change',
  // Push: the stored settings changed, whoever changed them.
  configChanged: 'config:changed',
  // The confirmation dialog's per-trigger "don't ask again" flip (the
  // triggers live in the assistant plugin's own config; ADR-0010)
  // — a narrow write, not a change of the app config.
  captureHotkeyStatus: 'shortcuts:capture-status',
  // The system-wide chords of GLOBAL commands (SDK 1.37, req-74 W5a): the
  // renderer owns the command registry and pushes the list; a press comes
  // back as a push, like `dailyOpen`.
  globalShortcutsSync: 'shortcuts:global-sync',
  globalShortcutPress: 'shortcuts:global-press',
  llmListModels: 'llm:list-models',
  llmTestConnection: 'llm:test-connection',
  llmModelSources: 'llm:model-sources',
  profileParts: 'profiles:parts',
  profileNoEffort: 'profiles:no-effort',
  llmDebugList: 'llm:debug-list',
  llmDebugClear: 'llm:debug-clear',
  llmDebugEntry: 'llm:debug-entry',
  llmCancel: 'llm:cancel',
  llmCapabilitiesChanged: 'llm:capabilities-changed',
  spellCheck: 'spell:check',
  spellSuggest: 'spell:suggest',
  spellLanguages: 'spell:languages',
  spellAddDictionary: 'spell:add-dictionary',
  spellAddWord: 'spell:add-word',
  // Drey Service: its state, the owner's preferences and actions.
  serviceStatus: 'service:status',
  servicePrefs: 'service:prefs',
  servicePrefsSet: 'service:prefs-set',
  serviceControl: 'service:control',
  serviceLogs: 'service:logs',
  // The month budget per API key (req-871).
  budgetList: 'budget:list',
  budgetSet: 'budget:set',
  budgetChanged: 'budget:changed',
  // A conversation's turn on a responder in main, its Stop, its stream (req-878, ADR-0133).
  conversationTurn: 'conversation:turn',
  conversationCancel: 'conversation:cancel',
  conversationSink: 'conversation:sink',
  conversationAdmit: 'conversation:admit',
  conversationPrivacy: 'conversation:privacy',
  conversationChatsList: 'conversation:chats:list',
  conversationChatsRead: 'conversation:chats:read',
  conversationChatsTruncate: 'conversation:chats:truncate',
  conversationChatsAnnotations: 'conversation:chats:annotations',
  // PlantUML through the installed plantuml.jar (req-654c).
  plantumlRender: 'plantuml:render',
  plantumlCancel: 'plantuml:cancel',
  plantumlStatus: 'plantuml:status',
  plantumlPick: 'plantuml:pick',
  // MCP vault server (ADR-0021).
  mcpStatus: 'mcp:status',
  mcpKey: 'mcp:key',
  mcpWriteRequest: 'mcp:write-request',
  mcpWriteDecision: 'mcp:write-decision',
  mcpWriteWithdrawn: 'mcp:write-withdrawn',
  mcpWriteShown: 'mcp:write-shown',
  // The assistant's external tools (milestone 63, ADR-0063).
  toolsStatus: 'tools:status',
  toolsReconnect: 'tools:reconnect',
  webTabsClear: 'web-tabs:clear',
  blockedSitesState: 'blocked-sites:state',
  blockedSitesOpen: 'blocked-sites:open',
  toolsApprovalRequest: 'tools:approval-request',
  toolsApprovalDecision: 'tools:approval-decision',
  toolsApprovalWithdrawn: 'tools:approval-withdrawn',
  toolsApprovalShown: 'tools:approval-shown',
  // The editor's open tabs, asked by the vault tools (milestone 78, ADR-0071).
  openDocsRequest: 'open-docs:request',
  openDocsReply: 'open-docs:reply',
  // Vault change push (ADR-0045): main -> renderer after any external or
  // MCP write lands -- formerly the MCP-only 'mcp:vault-changed'. Carries
  // the changed paths when a scoped reload is possible.
  vaultChanged: 'vault:changed',
  // A note's MRSF review sidecar (ADR-0113): read, write, the owner's name,
  // and the push when main changed a sidecar (a vault tool).
  reviewRead: 'review:read',
  reviewChange: 'review:change',
  reviewAuthor: 'review:author',
  reviewChanged: 'review:changed',
  commentsLeft: 'review:comments-left',
  // Session history (ADR-0043): a backup store under the user-data dir for
  // the text of tabs that have no file on disk (or unsaved edits), so they
  // survive a restart. The layout / tab list itself lives in the
  // renderer's localStorage, like the dock layout.
  // Local note history (milestone 60, ADR-0060).
  historyList: 'history:list',
  historyRead: 'history:read',
  historyCapture: 'history:capture',
  // The steps of a note: what a request changed in it, until Done or Undo.
  changeStepsList: 'change-steps:list',
  changeStepsFind: 'change-steps:find',
  changeStepsUndo: 'change-steps:undo',
  changeStepsFinish: 'change-steps:finish',
  changeStepsAccept: 'change-steps:accept',
  changeStepsChanged: 'change-steps:changed',
  // The owner's skills: the files of the prompts folders and the versions he put into use.
  skillsList: 'skills:list',
  skillsInTab: 'skills:in-tab',
  skillsUse: 'skills:use',
  skillsByItself: 'skills:by-itself',
  skillsUsers: 'skills:users',
  skillsChanged: 'skills:changed',
  // The packages the owner agreed to: folders in the Agent Plugins form, sources on GitHub, skills a plugin brings.
  agentPluginsPick: 'agent-plugins:pick',
  agentPluginsLookAt: 'agent-plugins:look-at',
  agentPluginsNews: 'agent-plugins:news',
  agentPluginsList: 'agent-plugins:list',
  agentPluginsAgree: 'agent-plugins:agree',
  agentPluginsEnabled: 'agent-plugins:enabled',
  agentPluginsApproval: 'agent-plugins:approval',
  agentPluginsRemove: 'agent-plugins:remove',
  agentPluginsChanged: 'agent-plugins:changed',
  // The Memory page: what Pia remembers about the owner and about the project in front.
  memoryList: 'memory:list',
  memoryChange: 'memory:change',
  memoryDelete: 'memory:delete',
  memoryRestore: 'memory:restore',
  memoryWaiting: 'memory:waiting',
  memorySettle: 'memory:settle',
  memoryChanged: 'memory:changed',
  // Windows is about to end the session: the page stores its unsaved text at once.
  sessionStoreNow: 'session:store-now',
  sessionWriteBackup: 'session:write-backup',
  sessionReadBackup: 'session:read-backup',
  sessionListBackups: 'session:list-backups',
  sessionDeleteBackups: 'session:delete-backups',
  // The in-app update system (milestone 82, ADR-0074): check, download,
  // install and the status push. Runs entirely in main; the renderer only
  // triggers and displays.
  updateGetStatus: 'update:get-status',
  updateCheck: 'update:check',
  updateDownload: 'update:download',
  updateInstall: 'update:install',
  updateOpenReleases: 'update:open-releases',
  updateGetOwnVersions: 'update:get-own-versions',
  updateAcceptOwnVersion: 'update:accept-own-version',
  updateGoBack: 'update:go-back',
  updateStatusChanged: 'update:status-changed', // push main -> renderer
  // Live builds (req-1012): the live home's state and the switches handed to its launcher.
  liveGetStatus: 'live:get-status',
  liveRunAction: 'live:run-action',
  // Plugin host (ADR-0044). Two FIXED channels, not per-plugin names: the
  // invoke payload carries { pluginId, method, payload } and main routes it
  // to that plugin's registered method allowlist; events fan out
  // renderer-side. pluginList is the discovery report for Settings.
  pluginInvoke: 'plugin:invoke',
  pluginEvent: 'plugin:event', // push main -> renderer
  pluginList: 'plugin:list',
  pluginsInService: 'plugin:in-service',
  // Local plugin packages: pick + install + remove, separate
  // channels so the install step is testable without driving the native
  // dialog. Changes apply on the next start — like `plugins.disabled`.
  pluginPickPackage: 'plugin:pick-package',
  pluginInstallPackage: 'plugin:install-package',
  pluginUninstall: 'plugin:uninstall',
  pluginChangePending: 'plugin:change-pending',
  // The publisher's own plugins (ADR-0233): the window names an id, never an address or a file.
  offeredPluginsGet: 'offered-plugins:get',
  offeredPluginsLook: 'offered-plugins:look',
  offeredPluginsInstall: 'offered-plugins:install',
  offeredPluginsCancel: 'offered-plugins:cancel',
  offeredPluginsChanged: 'offered-plugins:changed', // push main -> renderer
  newPluginLook: 'new-plugin:look',
  newPluginCreate: 'new-plugin:create',
  newPluginStop: 'new-plugin:stop',
  newPluginProgress: 'new-plugin:progress',
  appRelaunch: 'app:relaunch',
  // The Files panel's copy as a file list on the system clipboard (req-765).
  clipboardCopyEntries: 'clipboard:copy-entries',
  // Windows voice typing into the focused field (req-876).
  dictationStart: 'dictation:start',
  // The microphone for the main window's own page, while somebody dictates (ADR-0182).
  dictationMicrophone: 'dictation:microphone',
} as const;
