/**
 * `shared/plugin-api/renderer` — the RENDERER-side import surface of the
 * plugin SDK (ADR-0044): everything a plugin's `renderer` entry (or the
 * renderer plugin host) needs, including the DOM-typed contribution
 * surface from `plugin-api.ts`.
 *
 * Main-process code must not import this file — see the note in `index.ts`.
 */
export type { PluginStatus } from './versions';
export type { ComposerAttachSection, ComposerPartsProvider, ConversationComposer, ConversationScreen, ConversationStrip, ConversationStripPlace, DictationEnd, DictationListener, DictationSource, ScreenAnswer, ScreenState, ScreenTalk, Talk, TalkListener, TalkLook, ConversationCardContext, ConversationCardDrawn, ConversationCardRender, ConversationCardRenderer, ConversationStepEntry } from './plugin-api';
export { PLUGIN_API_VERSION } from './versions';

export type { ManifestValidation, PluginManifest } from './manifest';
export { PLUGIN_ID_PATTERN, pluginEnabled, validateManifest } from './manifest';

export type {
  PluginDescriptorForRenderer,
  PluginIpcEventPayload,
  PluginIpcInvokePayload,
} from './plugin-ipc';
export { PLUGIN_IPC_CHANNELS } from './plugin-ipc';

export type { PluginI18nApi, Unsubscribe } from './main-plugin-api';

// SDK 1.228 (ADR-0158): what the owner says about an element of a web page.
export type { ElementNote, ElementNoteOutcome, ElementNoteReceiver, ElementNotesApi, ElementSourceHint, PageElement } from './element-note';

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

// The shared payload types the plugin surface references, re-exported so a
// plugin imports them from one place.
export type {
  AskOutcome,
  ChatAttachment,
  ChatMessage,
  LlmCapabilities,
  LlmDebugEntry,
  LlmModelListing,
  PluginModelRow,
} from '../llm';
export type { ChosenModel, ProfileSettings } from './profiles';
export type { BudgetChange, BudgetsView, BudgetView, SpendReport } from '../budget';
export type { TagEntry } from './search-types';
export type { VaultFileEntry } from './vault-types';
export type { BranchTitleSource, FilesRootItem, RepositoryRef } from './files-root';
export type { WorkspaceStateReport, WorkspaceStateReports } from './workspace-states';
export type {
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
export type { SectionSearchScope } from './main-plugin-api';
export type { InlineSegment, InlineLinkSegment, InlineTextSegment } from './plugin-api';
export type {
  SdkTaskRecord,
  TaskQueryOptions,
  TaskQueryProvider,
  TaskQuerySort,
  TaskQueryStatus,
} from './main-plugin-api';

export type {
  ActiveDocument,
  BesideOptions,
  CodeMirrorModules,
  ContextMenuItem,
  DiffRequest,
  DocSplit,
  DocumentChangeEvent,
  FocusDocument,
  FileDecoration,
  FileDecorationTone,
  MetaBarAction,
  HandOverAnswer,
  HandOverCard,
  HandOverExtras,
  HandOverOutcome,
  HandOverProvider,
  MetaBarItem,
  MetaBarMenu,
  MetaBarMenuEntry,
  SectionState,
  SectionStateTone,
  DreyPluginApi,
  EditorContextMenuTarget,
  EditorExtensionSlot,
  EditorSurfaceContext,
  FileOpenerContrib,
  LinkHint,
  LinkTargetClaim,
  LinkTargetContrib,
  FrontmatterViewContrib,
  FrontmatterViewInput,
  FilesContextMenuItem,
  FilesContextMenuTarget,
  HighlightedSpan,
  MarkdownFormatAction,
  MarkdownViewHandle,
  MarkdownViewOptions,
  NotifyRequest,
  StateActionSpec,
  StateSpec,
  ToastRequest,
  PickerAnchor,
  PluginConfirmRequest,
  DatePickerOptions,
  ColorPickerOptions,
  MenuContribution,
  OpenDocumentInfo,
  OpenTabOptions,
  PluginCommand,
  PluginDocKindContrib,
  PluginDockSide,
  PluginRendererModule,
  PluginSelection,
  PluginSettingsPageContrib,
  SettingsButtonOptions,
  SettingsCardHandle,
  SettingsCardOptions,
  SettingsNumberOptions,
  SettingsRowHandle,
  SettingsRowOptions,
  SettingsSelectOptions,
  SettingsTextOptions,
  SettingsToggleOptions,
  SettingsUi,
  WorkspaceSettingsCardContrib,
  DefaultPromptRow,
  DefaultPromptSource,
  WorkspaceSettingsContext,
  PluginSettingsSection,
  PluginSettingsEntry,
  PluginStatusContext,
  PluginWidgetContrib,
  FindMenuEntry,
  FindScope,
  PanelMenuRow,
  FindChange,
  FindHeaderHandle,
  FindHeaderOptions,
  FindModeContrib,
  FindModeHandle,
  FindQuery,
  RewriteOutcome,
  RewriteRequest,
  StatusItemHandle,
  StatusItemSpec,
  RailItemSpec,
  RailItemHandle,
  RailItemTarget,
  FrameViewSpec,
  ViewColumn,
  ViewFrameLayout,
  ViewHandle,
  ViewRegion,
  ViewSpaceMount,
  ViewSpaceSize,
  ViewSpec,
  ViewTab,
  WholeSpaceViewSpec,
  MermaidAction,
  MermaidBlock,
  ToolbarButtonContrib,
  ConversationCard,
  ConversationCardAction,
  ConversationCardLine,
  ConversationCardRow,
  ConversationCardTrackedPart,
  ConversationCardTrackedBlock,
  ConversationCardTrackedRow,
  ConversationActionNeed,
  ConversationImage,
  ConversationMessage,
  ConversationMessageAction,
  ConversationSteps,
  ConversationTurnManifest,
  ConversationUsage,
  ConversationModels,
  ModelOption,
  CommentAnswer,
  CommentMessageInfo,
  CommentReviseRequest,
  RejectedChangeInfo,
  CommentReviser,
  ReviewProfile,
  ReviewProfileSource,
  CommentSuggestRequest,
  CommentSuggestRefusal,
  CommentSuggestResult,
  CommentThreadInfo,
  ConversationCommand,
  ConversationTarget,
  ConversationTargetProvider,
  ConversationTopic,
  ConversationThread,
  ConversationThreadMeta,
  PresetViewSpec,
  ViewPresetLayout,
} from './plugin-api';
export type {
  TranscriptAction,
  TranscriptAttachment,
  TranscriptEntry,
  TranscriptHandle,
  TranscriptImage,
  TranscriptOptions,
  TranscriptTool,
  TranscriptToolState,
} from './transcript';
export type { BoardCard, BoardCardDrag, BoardDrop, BoardHandle, BoardLane, BoardOptions, BoardSort } from './board';
export type {
  TerminalAppearance,
  TerminalFileLink,
  TerminalHandle,
  TerminalOptions,
  TerminalPaste,
  TerminalSearchOptions,
  TerminalSearchResults,
  TerminalSeam,
  TerminalSize,
} from './terminal';

// SDK 1.155 (req-895): the one question card's view and handle (`api.ui.createQuestionCard`).
export type {
  QuestionAnswer,
  QuestionCardCallbacks,
  QuestionCardView,
  QuestionContext,
  QuestionMode,
  QuestionOption,
  QuestionRecommendation,
  QuestionTone,
} from '../cards';
export type { QuestionCardHandle } from './plugin-api';

// SDK 1.221 (ADR-0148): the card of a question that waits (`api.ui.createDecisionCard`) and the form behind it.
export type {
  AskEffort,
  AskFault,
  AskFaultCode,
  AskLevel,
  DecisionAsk,
  DecisionCardCallbacks,
  DecisionCardOption,
  DecisionCardShow,
  DecisionCardView,
  DecisionDraft,
  DecisionOption,
} from '../cards';
export type { DecisionCardHandle } from './plugin-api';

// SDK 1.231 (ADR-0159): the report of a planned architecture change (`api.ui.createChangeReport`).
export type { ChangeReportAction, ChangeReportCallbacks, ChangeReportOutcome, ChangeReportReply, ChangeReportView } from '../cards';
export type { ChangeReportHandle } from './plugin-api';
// SDK 1.233: one page of such a change on its own (`api.ui.createChangedPage`).
export type { ChangedPageView } from '../cards';
export type { ChangedPageHandle } from './plugin-api';

// SDK 1.236 (ADR-0163): comments beside what a plugin draws (`api.ui.createCommentList`).
export type { CommentDrafts, CommentLine, CommentListHandle, CommentListSpec, CommentsHere, CommentTarget, ListedThread } from './comment-lists';
export type { CommentWriter, DocumentMessage, DocumentText, DocumentThread } from '../comment-documents';

// SDK 1.156 (req-896): the one plan card's view and handle (`api.ui.createPlanCard`).
export type { PlanCardPart, PlanCardView, PlanPartFact, PlanPartState } from '../cards';
export type { PlanCardCallbacks, PlanCardHandle } from './plugin-api';

/* eslint-disable drey/module-barrel -- the SDK names types only; through the barrel they would lead to Drey's inside (scripts/packages/guards.mjs) */
// SDK 1.160 (req-878, ADR-0133): responders — a turn, its sink, its result and Stop.
export type { ContextBlock, ContextDraft, ContextProvider } from '../conversation/context';
export type { ContextChipId } from '../conversation/context-chips';
export type { ComposerContext, SlashItem, SlashSection, SlashSource } from '../conversation/composer';
export type { ComposerChip, ComposerChipState, ComposerSelection, MentionItem, MentionSource } from '../conversation/composer-chips';
// SDK 1.175 (req-962): a conversation over the base's chat notes.
export type { SkillView } from './skills';
export type { ModelConversation, ModelConversationSpec, ModelTurnCards } from './plugin-api';
export type { ModelAsk, ModelAskOptions, ModelChatPlace, ModelRunningTurn, ModelTurn, ModelTurnParts, RunningTool } from '../conversation/model-conversation';
// SDK 1.170 (milestone 857's later change): what main admitted of a turn's attachments and what it left out, with why.
// SDK 1.180 (D-337): `AttachmentRefusal` `linked`, a file with a second name on disk (a hard link).
export type { AdmittedAttachments, AttachmentRefusal, FileAttachment, ImageAttachment, ImageDataAttachment, RefusedAttachment, ScratchAttachment, TurnAttachment } from '../conversation/attachments';
export type { ConversationRef, ConversationResponder, ModelChoice, ResponderImpl, AfterWriteFailure, AfterWriteStep, TurnDeclined, TurnHandle, TurnRequest, TurnResult, TurnSink, TurnStep } from '../conversation/responder';
/* eslint-enable drey/module-barrel */
