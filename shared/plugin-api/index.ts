/**
 * `shared/plugin-api` — the plugin SDK contract (ADR-0044), the plugin
 * analogue of `shared/ipc-api.ts`: a cross-layer contract outside the
 * feature-module rules.
 *
 * THIS BARREL IS DOM-FREE and is the import surface for the main process
 * (electron main + plugin `main` entries): manifest, version gate, the two
 * IPC payload shapes, and the main-process context.
 *
 * The renderer contribution surface (`DreyPluginApi`, DOM-typed) lives in
 * `plugin-api.ts` and is re-exported by `renderer.ts` — import THAT from
 * renderer-side code. `electron/tsconfig.json` excludes the DOM-typed
 * files from its no-DOM compile, so an accidental main-side import of
 * `renderer.ts` is a compile error, not silent leakage.
 */
export type { PluginStatus } from './versions';
export { PLUGIN_API_VERSION } from './versions';
export type { InstalledPlugin, PluginInstallAnswer, PluginInstallFailure } from './plugin-install';

export type { CompanionLayer, CompanionLayersProvider, CompanionProposal, CompanionTurnView, EarlierLesson, LessonReader, ProposedMemories, ProposedMemory } from './companion';

// SDK 1.125 (req-746): a view a model proposes -- DOM-free, so a plugin's main half names the same shapes.
export type {
  ViewPlan,
  ViewPlanColumn,
  ViewPlanRegion,
  ViewPlanTab,
  ViewProposal,
  ViewProposalFacts,
  ViewProposalPanel,
  ViewProposalVerdict,
  ViewProposalsApi,
} from './view-proposal';

export type { ConversationToolProvider } from './conversation-tools';
// SDK 1.267 (ADR-0204): what a plugin adds to Pia, and what the conversation needs to offer it.
export type { AbilityAnswer, AbilityArgs, AbilityCall, AbilityCard, AbilityEffect, AbilityFile, AbilityNews, AbilityNewsUnknown, AbilityOpener, AbilityOutside, AbilityPicture, AbilityRequest, AbilityText, AbilityThing, AbilityThings, AbilityTool, PluginAbility } from './abilities';
export type { OwnerChat, OwnerChatAnswer, OwnerChatAnswered, OwnerChatAnswering, OwnerChatCard, OwnerChatClick, OwnerChatClicked, OwnerChatEvent, OwnerChatFile, OwnerChatFileRef, OwnerChatMessage, OwnerChatPicture, OwnerChatProfiles, OwnerChatQuestion, OwnerChatRow, OwnerChatSent, OwnerChatWaiting, OwnerChatTurn, OwnerChatView, OwnerChats, OwnerChatsState, PluginOwnerChats } from './owner-chats';
export type { AbilityAsk, AbilityChats, AbilityConversation, AbilityDone, AbilityNewsList, AbilityNewsSaid, AbilityOpened, AbilityOpenRequest, AbilityOutcome, AbilityPress, AbilityPressed, AbilityRefused, AbilityState, PluginAbilities } from './ability-chat';
// SDK 1.246 (ADR-0177): a page the Assistant reads in a tab.
export type { ClosedReason, MainWebTabsApi, OwnTab, OwnTabText, OwnTabOrder, PageBeside, PageControl, PageDid, PageFault, PageSend, PlainResult, SitePass, SiteRefusal, SiteRuling, SitesCheck, TabPass, TabRuling, TabsCheck, UnaskedSearches, WebTabAnswer, WebTabChat, WebTabNeed, WebTabNeedKind, WebTabOrder, WebTabPage, WebTabRead, WebTabReader, WebTabUse } from './web-tabs';
// SDK 1.258 (ADR-0190): a picture of a web page on its way into a note.
// eslint-disable-next-line drey/module-barrel -- the SDK names types only; through the barrel they would lead to Drey's inside (scripts/packages/guards.mjs)
export type { WaitingPicture } from '../conversation/responder';
export type { AskForPicture, WebPictureQuestion } from './web-pictures';
export type { GuideCall, GuideEntry, GuideRequest, PluginGuide } from './guides';
export type { FilingFolder, FilingPlace, FilingReads, FilingResult, FilingState, FilingStep, NoteFilingApi } from './note-filing';
// SDK 1.270 (ADR-0208): what Pia remembers.
export type { MemoryAbout, MemoryChange, MemoryDone, MemoryItem, MemoryKeep, MemoryLine, MemoryOlder, MemoryReader, MemoryRefusal, MemoryReply, MemoryStanding, MemoryWords, PluginMemory } from './memory';
// SDK 1.273 (ADR-0211): models a plugin brings for Pia.
export type { ModelCan, ModelEvent, ModelRequest, ModelSource, ModelTools, PluginModels, SourceModel } from './models';
export type { AgentSkill, AgentSkills, AgentSkillView, GivenSkill, ModelSkills, PluginSkills, SkillReader, SkillUsers, SkillWithheld } from './skills';

// SDK 1.228 (ADR-0158): what the owner says about an element of a web page.
export type { ElementNote, ElementNoteOutcome, ElementNoteReceiver, ElementNotesApi, ElementSourceHint, PageElement } from './element-note';

// SDK 1.209: what Drey Service runs comes as parts.
export { COMPONENT_ACTIONS, SHELL_HANDOVER_REASONS, parseHandoverReason } from './service-part';
export type {
  ComponentAction,
  ComponentReply,
  HandoverReason,
  NotesAccess,
  NotesFolder,
  NotesFolderReader,
  NotesFolders,
  NotesRight,
  RunningServicePart,
  SecretSetting,
  ServiceComponentRow,
  ServiceComponentRowState,
  ServicePart,
  ServicePartContext,
  ServicePartNotes,
  ServicePartSessions,
  ServicePartSettings,
  ServiceReply,
} from './service-part';

// SDK 1.217: what a part shows of itself.
export type {
  ServiceBlock,
  ServiceBlockRow,
  ServiceMenuChoice,
  ServiceMenuEntry,
  ServiceNotice,
  ServicePartLook,
  ServicePartView,
  ServiceRowView,
  ServiceSession,
  ServiceSessionFact,
  ServiceSettingsRow,
} from './service-view';

// SDK 1.213: a plugin's part in Drey Service, from Drey's side.
export { PLUGIN_PART_LIMITS_MS } from './plugin-service';
export type { PluginPartCall, PluginServiceApi, PluginServicePart, ServiceFollowOutcome, ServiceLink, ServiceStanding, ServiceStartPlan, ServiceView } from './plugin-service';

export type { ChosenModel, ProfileInForce, ProfileSettings, TurnProfileRequest } from './profiles';
export type { AppSettings, MainAppSettings, SettingsKeys, TemplateFolders, WebSearchSettings } from './app-settings';
export type { AskOptions, PickFileOptions } from './dialogs';
export type { BinAnswer, PluginFiles, ShownFolder } from './files';
export type { NewWorkspaceOrigin, NoteHistoryPlace, PrepareWorkspace, RegisteredSource, RegisteredWorkspace } from './workspace-types';

// SDK 1.177 (req-988): the command-run seam, main side.
export type { CommandRunEvents, CommandRunHandle, CommandRunner, CommandRunRequest } from './command-runner';

export type {
  PluginMcpTool,
  McpToolCaller,
  PluginMcpToolProvider,
  PluginMcpToolResult,
} from './mcp-tools';

export type { ManifestValidation, PluginManifest } from './manifest';
export { PLUGIN_ID_PATTERN, filesNamedIn, pluginEnabled, validateManifest } from './manifest';

export type {
  PluginDescriptorForRenderer,
  PluginIpcEventPayload,
  PluginIpcInvokePayload,
} from './plugin-ipc';
export { PLUGIN_IPC_CHANNELS } from './plugin-ipc';

export type {
  TagEntry,
  TagPrefixStyle,
  TagRoleId,
  TagRoleMatch,
  TagRoleStyle,
  SectionHit,
  SectionSearchPage,
  SectionSearchPageRequest,
  HitMark,
  TagSearchHit,
  TagSearchQuery,
  TextMatchOptions,
} from './search-types';

// The shared payload types the main-side surface references (`llm.chat`),
// re-exported so a plugin main imports them from one place.
export type {
  ChatAttachment,
  ChatMessage,
  LlmDebugEntry,
  LlmModelListing,
} from '../llm';
export type { BudgetChange, BudgetsView, BudgetView, SpendReport } from '../budget';

// SDK 1.236 (ADR-0163): documents of a plugin that take comments.
export type {
  CommentDocument,
  CommentDocumentInfo,
  CommentDocumentSource,
  CommentKept,
  CommentWriter,
  DocumentMessage,
  DocumentText,
  DocumentThread,
  ProgramComment,
  ProgramMessage,
} from '../comment-documents';

export type { DrawingEngine, DrawingsApi, MadeDrawing } from './drawings';

export type {
  DocumentRoute,
  DocumentRouteSaveResult,
  MainChatOptions,
  MainPluginContext,
  TakeCertificateRequest,
  MainPluginModule,
  NoteSavedEvent,
  SaveHook,
  SaveHookResult,
  SectionSearchProvider,
  TagStyles,
  SectionSearchScope,
  SdkTaskRecord,
  TaskQueryOptions,
  TaskQueryProvider,
  TaskQuerySort,
  TaskQueryStatus,
  PluginI18nApi,
  Unsubscribe,
  VaultChangeEvent,
  VaultChangeEventKind,
  FilesContextMenuTarget,
  FilesContextMenuItem,
  VaultOpOptions,
  MarkdownListOptions,
  NoteRewriteResult,
  NoteStamp,
  SweptNote,
  NoteSweepRequest,
  NoteListingGaps,
  UnreadPlace,
} from './main-plugin-api';
