/**
 * The chat engine (ADR-0048): the ask flow against a chat note — the
 * bug-10(b) resolution. The note IS the conversation's source of truth:
 * every turn is appended before/after the call, a follow-up replays the
 * FULL persisted history (tool calls/results as real message pairs,
 * applied edits with their document), and only a provider-side session
 * (claude-code `--resume`) skips the replay. The old sidecar thread and
 * its ~12-message cap are gone for conversations.
 *
 * Failure semantics: a failed or cancelled generation truncates back the
 * just-appended user turn, so the note only ever shows completed
 * exchanges (the renderer keeps the question text for a re-send). A
 * resumed provider session that has gone stale gets ONE full-replay
 * retry before the failure surfaces.
 */
import type {
  ChatAttachment,
  ChatMessage,
  LlmChatResult,
  ToolCallEvent,
  ToolSpec,
  AssemblyManifest,
  ContextLayer,
  LlmUsage,
  TurnManifest,
} from '../../../shared/llm';
import { isUnasked } from '../../../shared/conversation';
import { LearnedWindows, PICTURE_TOKENS, TOOL_RESULT_MAX_CHARS, againOf, calledToolsOf, capResult, manifestFor, manifestUsageOf, partialOf, windowExceeded } from '../../../shared/llm';
import { accessReach, CHANGING_TOOL_NAMES, nobodyToAsk, readsPrivate, vaultAccessOf, type AccessWorkspace, type VaultAccess } from '../../../shared/vault-tools';
import { connectionKey } from '../../../shared/config/connection-key';
import { isLocalEndpoint } from '../../../shared/config/local-endpoint';
import type {
  RefusedAttachment,
  AfterWriteFailure,
  ChatNoteStore,
  ConversationTitles,
  ThingRef,
} from '../../../shared/conversation';
import { seedIdentity } from '../../../packages/companion/src';
import { BOUND_KEY, BUILD_BOUND, COMPANION_PROPOSE_TOOL, CONNECTION_CHANGED_KEY, EXTERNAL_BOUND, FOREIGN_UNRECORDED_KEY, MEMORY_LINE_BOUND, SKILL_AWAY_KEY, UNRECORDED_KEY, bindTurn, isBound, recordedAttachments, type AskRefusalKey } from './conversation-binding.js';
import { SKILL_DRAFT_TOOL, type SkillDraftTool } from './skill-draft-tool.js';
import { SKILL_READ_TOOL, TurnSkills, isSkillNote, pickedSkills, skillsBlock, skillsOfLastQuestion } from './turn-skills.js';
import { ForeignReads, type ForeignTurn } from './foreign-reads.js';
import { typedMessages, withoutTabTexts } from './own-tabs-turn.js';
import { ownWords, typedOf } from './own-words-turn.js';
import { PrivateReads, TurnRead } from './private-reads.js';
import { foreignOf, judgeOne, nameJudge, type ReadJudge } from './replay-access.js';
import { waitingBeside, type WaitingBesidePorts } from './waiting-beside';
import { pickPreviewStyle } from '../../../shared/text-diff';
import { isPdfPath, PDF_NAMED } from '../../../shared/pdf-text';
import { ownToolRefusal, ownTools, type RightsNow } from './own-tools.js';
import { CREW_REQUEST_TOOL_NAME, crewRequestSpec } from './crew-tool.js';
import { BUILD_SPEC, BUILD_TOOL_NAME, buildMetaOf, buildRequestOf, buildResultText, type BuildOutcome, type BuildRequest } from './build-tool.js';
import { isHisOwn, type Opener } from './open-tool.js';
import { reportEntries, reportsText } from '../shared/own-answer.js';
import type { OrderedBy } from './own-answers.js';
import { OPEN_TOOL_NAME } from '../shared/open.js';
import { PROPOSE_VIEW_TOOL_NAME, SeenFiles, proposeViewSpec, viewAskOf, viewMetaOf, viewResultText } from './view-tool.js';
import { MemoryDesk } from './memory-desk.js';
import { MEMORY_SPECS, MEMORY_TOOLS, memoryLayer } from './memory-tools.js';
import { memoryOfTurn, withoutOwnMemory, type MemoryPort } from './memory-turn.js';
import { FILE_REPORT_SPEC, FILE_REPORT_TOOL, REPORT_READY, ReportDesk } from './report-tool.js';
import { NEEDS_WEB_RESULT, NEEDS_WEB_SPEC, NEEDS_WEB_TOOL_NAME } from './needs-web-tool.js';
import { AskedQuestions, QUESTION_SPEC, QUESTION_TOOL_NAME } from './question-tool.js';
import { questionsBlock } from '../shared/chat-question.js';
import type { ViewProposal, ViewProposalVerdict } from '../../../shared/plugin-api';
import { formatDateTime } from '../../../shared/timestamp';
import type { AbilityConversation, AbilityDone, AbilityRequest, AbilityState, TurnProfileRequest, AskForPicture, CompanionLayer, CompanionLayersProvider, GuideEntry, FilingReads, MainAppSettings, NoteFilingApi, PluginSkills, ProfileInForce, SdkTaskRecord, WebPictureQuestion, WebTabChat, WebTabPage } from '../../../shared/plugin-api';
import {
  DEFAULT_MAX_OUTPUT_TOKENS,
  defaultContextWindow,
  externalToolSources,
  knownContextWindow,
  validContextWindows,
  type ExternalToolSources,
} from '../../../shared/app-config';
import { isEffortLevel, type EffortLevel, type EffortUse, type LlmCapabilities } from '../../../shared/llm';
import type { AskRequest, AssistantOutcome } from '../shared/ask';
import { MAX_WITH_SCANS, quoteSelection } from '../shared/ask.js';
import { extractDocumentFence } from '../shared/document-fence';
import {
  ChatBuildMeta,
  ChatViewMeta,
  ChatNoteAttachment,
  ChatNoteFrontmatter,
  ChatNoteTurn,
  ChatNoteView,
  ChatToolEntry,
  ChatTurnUsage,
  EDIT_PROPOSAL_MARKER,
  lessonsToRecord,
  storedTexts,
  toolEntriesFromTrace,
} from '../shared/chat-note.js';
import { buildReplayMessages } from '../shared/chat-replay.js';
import type { ChatNotePatch } from '../../../shared/conversation';
import { profileLayer } from './profile-layer';
import { selectionRecordOf } from './selection-record';
import {
} from '../shared/note-view.js';
import { ChatSessions } from './chat-sessions';
import { lessonsBlock, type GivenLessons } from './lessons';
import { buildNotePrompt, historyTurnsOf } from './note-prompt';
import { TurnClock } from './turn-clock';
import { buildAskUserMessage, openCommentsBlock } from './ask-prompts';
import { CARRIED, documentNamed, namingOf, readInTrace, VAULT_LOOK_TOOL, VAULT_READ_TOOL, withoutUnread, type Naming } from './naming';
import { drawingFormat } from '../../../shared/drawing/drawing-file';
import { sectionChangesBlock } from '../../../shared/markdown/section-changes';
import type { SeenDocument } from './document-seen-store';
import { defaultEffort, type EffortOccasion } from '../shared/effort.js';
import { isConceptNote } from '../../../shared/markdown/note-kind';
import { guidesOffered } from './guide-layer';
import { systemLayers, type PromptAction, type SystemPromptInput } from './system-prompt';
import { ERRAND_KEYS, errandBlock, namesOf, openErrands, startErrand } from './errand-turn';
import type { ErrandPlace, FoundErrand } from '../../../shared/errands';
import type { WebClosed } from './web-reach';
import { templateAt, templateRule, type TemplateTools } from './template-tools';
import {
  TASKS_LIST_TOOL_NAME,
  matchTasksInAnswer,
  refineTasksEntries,
} from './tasks-tool.js';
import { DEFAULT_CHATS_DIR, isAutoSavePath } from '../../../shared/structural-folders';
import { isAbort, normalizeDoc } from './doc-reply';
import { afterWrite } from './after-write';
import { NO_IMAGES, turnImages, type ImagePorts } from './turn-images';
import { NO_SCANS, turnScans, type ScanPorts } from './turn-scans';
import { AbilityTurn, guidesReadIn, pointedAt, statesBlock, thingsBlock, type ToldThing } from './ability-turn';
import { awayReplay } from './away-replay';
import { CallVaults } from './call-vaults';
import { TurnChanges, type TurnChange } from './turn-changes';
import { TurnPages } from './turn-pages';
import { confirmWords, type WordsOnlyPorts } from './words-only';
import { withLayeredPrompts, type ComposedPrompt } from '../../../packages/workspace/src/prompts';

/** One completion call with the engine's needs; abort via `taskId` (ADR-0014). */
export type ChatFn = (
  messages: readonly ChatMessage[],
  options?: {
    taskId?: string;
    vaultTools?: boolean;
    /** The ask's resolved target vaults: what the vault tools may read and change (ADR-0071). */
    vaultToolsScope?: readonly string[];
    /** The attached note: in scope whatever the chip says. */
    vaultToolsFiles?: readonly {
      vaultId?: string | null;
      path: string;
      /** Its text as this call's message carries it; absent: the message only names it. */
      text?: string;
    }[];
    /** `write`: the owner asks in this conversation, so his change is written at once (SDK 1.242). */
    vaultToolsChanges?: 'write' | 'propose';
    /** The errand he pressed: the one place this call may write (SDK 1.245). */
    vaultToolsErrand?: ErrandPlace;
    /** Vault tools this call leaves out (req-675: the owner's action decides). */
    vaultToolsExclude?: readonly string[];
    /** req-698 (SDK 1.127): who the call's comments and suggestions are signed by — a review pass's profile. */
    vaultToolsAuthor?: string;
    /** SDK 1.252: the model may look at pictures of the vault. */
    vaultToolsPictures?: true;
    /** One change a vault tool of this call made. */
    onVaultChange?: (change: { vaultId: string; path: string; before: string; after: string; step?: string; record?: string; places?: number }) => void;
    /** web_search, web_fetch + the user's MCP servers (SDK 1.15, ADR-0063). */
    externalTools?: boolean;
    /** ADR-0177: a page may open in a tab for this chat (SDK 1.246). */
    webTabs?: WebTabChat;
    /** ADR-0190: shows the owner a picture before it goes into a note (SDK 1.258). */
    askForPicture?: AskForPicture;
    /** req-611: the read-only repository tools over the open workspace's repositories (SDK 1.111). */
    repoTools?: boolean;
    /** req-677: tools whose answer ends the call as its text (SDK 1.112). */
    finalTools?: readonly string[];
    /** req-883: the registered tool groups the call takes (SDK 1.163). */
    toolGroups?: readonly string[] | 'all';
    /** ADR-0175: the call may read the guides (SDK 1.243). */
    guides?: true;
    /** ADR-0204: the tools other plugins gave the Assistant (SDK 1.267). */
    abilities?: AbilityConversation;
    sessionRef?: string;
    attachments?: ChatAttachment[];
    onDelta?: (text: string) => void;
    /** ADR-0215: the message came from a page outside Drey. */
    away?: true;
    /** The model's reasoning as it streams in (display only, req-371). */
    onReasoning?: (text: string) => void;
    /** The output cap the call asks for (D-108: the setting, not the provider's 4096). */
    maxOutputTokens?: number;
    /** The plugin's own tool specs (ADR-0049), merged into the call's tool set. */
    tools?: readonly ToolSpec[];
    /**
     * Runs one plugin tool call; resolved text is the tool result. The
     * signal is the ask's cancellation (SDK 1.36): a tool that waits on
     * the user races its waits against it and rejects with an
     * `AbortError`-shaped error the loop lets through.
     */
    onToolCall?: (name: string, argsJson: string, signal?: AbortSignal) => Promise<string>;
    /** Round budget override (absent: the user's `tools.maxRounds`). */
    maxToolRounds?: number;
    /** Cache this call's prompt prefix where the provider takes breakpoints (SDK 1.68, req-349). */
    promptCache?: boolean;
    /** How much the model thinks (`turnEffort`); absent: the model's own default. */
    effort?: EffortLevel;
    /** Progress of the tool loop, one `start` and one `end` per call. */
    onToolEvent?: (event: ToolCallEvent) => void;
    /** SDK 1.188: a vault-set or repository call of this call let through something of a *Private* folder. */
    vaultToolsReadPrivate?: (call: { readonly name: string; readonly argsJson: string }) => unknown;
    /** SDK 1.257: the vault the call that runs now worked in. */
    vaultToolsWorkedIn?: (vaultId: string, folders?: readonly string[]) => void;
    vaultToolsBound?: () => boolean;
    /** SDK 1.226 (ADR-0152): the sources of text from others the conversation read, and the host's word on more of them. */
    vaultToolsForeign?: () => readonly string[];
    vaultToolsReadForeign?: (sources: readonly string[]) => unknown;
    /** SDK 1.182: refuses an external tool's call (web, MCP) before it runs; null lets it run. */
    vetExternalCall?: (name: string, argsJson: string) => string | null;
  },
) => Promise<LlmChatResult>;

/** The options of one call, as the engine names them to its chat function and to `toolSpecs`. */
export type ChatCallOptions = Parameters<ChatFn>[1];

/** H3 (review round 4): the right of the turn's own model, read when it is asked; undefined = no workspace, no gate. */
export type TurnAccess = () => Promise<VaultAccess | undefined>;

export interface ChatEnginePorts extends WordsOnlyPorts, ImagePorts, ScanPorts, WaitingBesidePorts {
  /** req-874: the base's title service (`ctx.conversations.titles`); absent = the chat keeps its first-question title. */
  titles?: ConversationTitles;
  /** Whether the profile of the turn may use what a plugin adds; absent: all. */
  mayUse?(pluginId: string): boolean;
  /** The assistant's name in force; absent = the shipped one. */
  assistantName?(): string;
  /**
   * Vault text read for attachment re-hydration, from the vault the attachment was judged in (`vaultId`; null: the
   * active one) and no other; `null` = missing/unreadable.
   */
  readVaultText(path: string, vaultId: string | null): Promise<string | null>;
  /**
   * ADR-0141: the read point's verdict on a vault file for a reader (`ctx.vault.judgeRead`, by real path; fail closed
   * where the host has none). Absent (the specs): the turn's lists judge by name.
   */
  judgeRead?: ReadJudge;
  /**
   * The registered vaults (ADR-0051) with their active flag: the tools
   * note's vault list AND the ask's scope resolution (ADR-0069) read it.
   * `exists: false` marks a vault whose folder is gone (D-141).
   */
  listVaults(): Promise<readonly { id: string; name: string; active: boolean; chatsDir?: string; exists?: boolean; path?: string; dailyDir?: string }[]>;
  /** The vault in front now, where the template library is read; absent: the turn's own. */
  vaultInFront?(): Promise<string | null>;
  /** Delta forwarding to the panel (the plugin's own `chat:delta` event). */
  onDelta(taskId: string, text: string): void;
  /** His message stands in the chat, before anything is sent. */
  onAsked?(taskId: string, asked: { readonly chat: string; readonly at: string; readonly turn: number }): void;
  /** Reasoning forwarding to the panel (`chat:reasoning`, req-371). */
  onReasoning(taskId: string, text: string): void;
  /** One step of the running tool loop, forwarded to the panel (`chat:toolEvent`). */
  onToolEvent(taskId: string, event: ToolCallEvent): void;
  /** What became of the page the running call reads in a tab. */
  onPage?(taskId: string, call: ToolCallEvent, page: WebTabPage): void;
  /** The running call asks the owner about a picture; true: he wants it in the note. */
  askForPicture?(asked: { readonly taskId: string; readonly call: ToolCallEvent }, question: WebPictureQuestion, signal?: AbortSignal): Promise<boolean>;
  /**
   * The `tasks_list` tool (SDK 1.11): the spec rides the
   * call's tool set and `run` executes one call against the base task
   * index; `query` reads the index directly (the post-hoc block). `null` =
   * no task provider registered — the tool stays unattached and the
   * prompts don't mention it. `access` (review round 4, H3): the right of the TURN's model, read per query;
   * `onPrivate`: a query showed a task of a *Private* folder — the turn read Private (the conversation binding).
   * `vaultIds`: the vaults the turn began with; a project opened while it runs is none of them. `foreign` is told of a
   * task from a folder with text from others.
   */
  tasksTool(access: TurnAccess, onPrivate: () => Promise<void>, vaultIds: ReadonlySet<string>, foreign: ForeignTurn): {
    spec: ToolSpec;
    run(argsJson: string, signal?: AbortSignal): Promise<string>;
    query(opts?: {
      includeDone?: boolean;
      status?: 'open' | 'done' | 'all';
      vaultId?: string;
      sort?: 'file' | 'due' | 'priority' | 'importance' | 'completed';
    }): Promise<readonly SdkTaskRecord[]>;
  } | null;
  /**
   * The template_* tools (SDK 1.14): list/read/write/
   * delete over the vault's configured template folder. Gated by the
   * `tools.templates` group; its write rule defaults to unconfirmed
   * (structural, low-risk content; deletes go to
   * the recycle bin). `read.bound` (ADR-0141 rule 3): the conversation read *Private* — a template change outside it is
   * asked; `read.foreign` (ADR-0152): after text from others every one is.
   */
  templateTools(access: TurnAccess, onPrivate: () => Promise<void>, mayReadPrivate: boolean, read: { readonly bound: () => boolean; readonly foreign: ForeignTurn }): TemplateTools | null;
  /**
   * req-684: the `build` tool's work — the attached or named note, or a plain order, handed to the crew
   * through the desk (the renderer's hand-over seam, the bar's very Build). Absent = the tool is never
   * attached; it is attached only while a crew exists (`crew: 'elsewhere'`, ADR-0071).
   */
  build?(request: BuildRequest, signal?: AbortSignal): Promise<BuildOutcome>;
  /** ADR-0208: Pia's memory (`ctx.memory`) and the workspace a turn runs in. Absent: a chat remembers nothing. */
  readonly memory?: MemoryPort;
  /** Where a report may be filed (`ctx.vault.filing`). Absent: `file_report` is never attached, and a report stays in the chat. */
  filing?(): Pick<NoteFilingApi, 'check'> | undefined;
  /**
   * req-746: the host's check of a view Pia proposes (`api.ui.viewProposals.check`, through the renderer).
   * Absent = `propose_view` is never attached; present, it rides a composer turn whose request carries the facts.
   */
  proposeView?(proposal: ViewProposal, signal?: AbortSignal): Promise<ViewProposalVerdict>;
  /** ADR-0224: opens what he asks to see. Absent: nothing is. */
  readonly opener?: Pick<Opener, 'spec' | 'run'>;
  /**
   * req-581: the companion the SDK's seam offers (SDK 1.96 `ctx.companion.layersProvider()`),
   * read when a turn starts; null, or absent, = none, and the turn runs on the seed identity.
   */
  companion?(): CompanionLayersProvider | null;
  /**
   * req-581: the tools a call with these options offers, as the host merges them
   * (`ctx.llm.toolSpecs`) — the turn's budget is taken against them and its manifest records
   * them. Absent: only the options' own `tools` count (the specs).
   */
  toolSpecs?(options: ChatCallOptions): readonly ToolSpec[];
  /** ADR-0175: the guides there are now (`ctx.guides.list`). Absent: none is named. */
  guides?(): readonly GuideEntry[];
  /** ADR-0204: whether a tool another plugin added reaches the internet, so the Web button counts without any source of its own. */
  abilitiesReachWorld?(): boolean;
  /** ADR-0214: a call of an ability ran in the chat. `order` (ADR-0227): it answers a message of his; null: he did not write what it answers. */
  abilityRan?(chat: string, done: AbilityDone, order: OrderedBy | null): void;
  /** ADR-0204: how things stand with what other plugins added (`ctx.abilities.states`). Absent: nothing did. */
  abilityStates?(request: Omit<AbilityRequest, 'workspaceId'>): Promise<readonly AbilityState[]>;
  /** ADR-0204: what the plugins say of the things a message carries (`ctx.abilities.told`); one that is gone is left out. */
  thingsTold?(things: readonly ThingRef[], request: Omit<AbilityRequest, 'workspaceId'>): Promise<readonly ToldThing[]>;
  /** ADR-0181: the owner's skills (`ctx.skills`). Absent: there are none. */
  skills?: PluginSkills;
  /** ADR-0181: the tool that makes the draft of a new skill, under this turn's reader; null, or absent: no folder takes one. */
  skillDraft?(access: TurnAccess, mayReadPrivate: boolean, read: { readonly bound: () => boolean; readonly foreign: ForeignTurn }): SkillDraftTool | null;
  /**
   * req-581: where a note turn's manifest is kept, one line per turn beside its chat note's
   * record. Absent: no manifest is written.
   */
  manifests?: {
    append(vaultId: string, chatPath: string, manifest: TurnManifest): Promise<void>;
  };
  /** req-581: the vault the chat notes of this panel belong to (the active one); null when there is none. */
  activeVaultId?(): Promise<string | null>;
  /**
   * req-817: the workspaces with Pia's right on their folders (SDK `ctx.vault.listWorkspaces`). Inside one the
   * right decides what her vault tools reach (decision 4) and her reach stands in the prompt; absent or empty =
   * no workspace, the turn's vaults alone bound the tools (decision 7).
   */
  workspaces?(): Promise<readonly AccessWorkspace[]>;
  /**
   * req-842, req-843 (ADR-0131): the shipped defaults (the owner rule, the senior architect profile) composed over the
   * owner's personal and the active workspace's prompt layer; the call's system and user messages carry them in place
   * of the defaults' bytes. Absent or empty = the defaults.
   */
  promptLayers?(): Promise<readonly ComposedPrompt[]>;
  /** ADR-0152: the marked folders whose prompt files ride along with the message (`prompt-sources.ts`). */
  promptSources?(message: string, layers: readonly ComposedPrompt[]): Promise<readonly string[]>;
  /** ADR-0152: asks the owner for a call of the Assistant's own (`ctx.llm.confirmCall`); absent: nobody can be asked. */
  confirmCall?(call: { readonly tool: string; readonly args: Readonly<Record<string, unknown>>; readonly foreign: readonly string[]; readonly signal?: AbortSignal }): Promise<string | null>;
  /**
   * req-654a: how many comment threads on the attached note are open (SDK 1.105
   * `ctx.vault.openCommentCount`). Absent: the open comments do not ride the turn.
   */
  openCommentCount?(path: string, vaultId: string): Promise<number>;
  /**
   * req-674: the document text a chat's last turn saw, kept on this machine (`document-seen-store.ts`),
   * keyed by the active vault and the chat note. Absent: no diff of the owner's changes rides a turn.
   */
  seenDocuments?: {
    read(vaultId: string, chatPath: string): Promise<SeenDocument | null>;
    write(vaultId: string, chatPath: string, seen: SeenDocument): Promise<void>;
  };
  /** A new chat whose first turn failed was removed: what was kept beside it goes too. */
  discarded?(chatPath: string, vaultId: string): Promise<void>;
  /** A line for the field log; absent in the specs. */
  log?(message: string, level?: 'info' | 'warn'): void;
  /** The catalog's sentence a turn is refused with before anything is sent (ADR-0091); absent: the key itself. */
  sentence?(key: AskRefusalKey): string;
}

export interface ChatAskResult {
  chatPath: string;
  outcome: AssistantOutcome;
  /** Images the model did not get, each with its reason (`TurnResult.refused`). */
  refused?: readonly RefusedAttachment[];
  /** D-314: the turn is written, but these steps after the write failed (`TurnResult.afterWrite`). */
  afterWrite?: readonly AfterWriteFailure[];
  /** The conversation read *Private* and the words may not go into the thread: they stay in the chat. */
  held?: true;
}

/** The answer of a turn whose tools ran but whose model never said anything. */
const NO_ANSWER_AFTER_TOOLS =
  'The model used tools but gave no answer. What it did is listed below: ask again, or rephrase the question.';

/** The answer of a turn whose model failed after its tools had run; the error stands in its card. */
const BROKE_OFF = 'The answer broke off after tools had run. What they did is listed with this answer.';
const ERROR_MAX = 500;

/** req-581: what the companion brings to a turn. */
interface CompanionRide {
  /** Its layers, in prompt order; one that names a tool rides only a call that offers it (ADR-0071). */
  readonly layers: readonly CompanionLayer[];
  /** The owner's own instructions, on a turn whose role is not the companion's. */
  readonly instructions?: readonly CompanionLayer[];
  readonly tools: readonly ToolSpec[];
  /** Answers one of {@link tools}; null = the turn offers none. */
  readonly call: ((name: string, argsJson: string) => Promise<string>) | null;
}

/** The companion's layer that holds what the owner wrote for every role that writes for him, and nothing about the companion. */
const OWNER_LAYER = 'owner';

/** No plugin brings a companion: Drey's own assistant answers, with nothing beside its identity. */
const seedRide = (name: string): CompanionRide => ({ layers: [{ id: 'identity', group: 'identity', text: seedIdentity(name) }], tools: [], call: null });

/** req-581: the model's context window the budget is taken from — the per-model setting, else the provider's default (the engine's rule). */
function contextWindowOf(config: MainAppSettings): number {
  return validContextWindows(config.llm.contextWindows)[config.llm.model ?? ''] ?? defaultContextWindow(config.llm.provider);
}

/**
 * What a prompt leaves free besides the reply where the tool loop ends at the window: a long chat that filled it would
 * leave no room for a single tool's answer, however often he presses *Continue*.
 */
function toolRoomOf({ llm }: MainAppSettings, withTools: boolean): number {
  return withTools ? Math.floor((knownContextWindow(llm, llm.model) ?? 0) / 4) : 0;
}

/**
 * Whether the last answer came from a provider with sessions of its own. One that counted its tokens did not
 * (`turnUsageOf`): in a chat from before the session was cleared by such an answer, the session misses that turn.
 */
function ownLastAnswer(turns: readonly ChatNoteTurn[]): boolean {
  const last = [...turns].reverse().find((turn) => turn.role === 'assistant' && turn.text !== '');
  return last?.meta.usage === undefined && last?.meta.news === undefined; // a session knows nothing of what was said unasked since
}

/**
 * req-842, req-843: the messages with each default in the instructions swapped for its composition. The owner's
 * messages are never searched: a note he attached may quote a default, and its text goes out as it is.
 */
function withLayers(messages: readonly ChatMessage[], composed: readonly ComposedPrompt[]): ChatMessage[] {
  return messages.map((message) => (message.role === 'system' && message.content !== null ? { ...message, content: withLayeredPrompts(message.content, composed) } : message));
}

/** A tool call's arguments as the companion's seam takes them; the loop checked them as a JSON object. */
function toolArgsOf(argsJson: string): Readonly<Record<string, unknown>> {
  try {
    const parsed: unknown = JSON.parse(argsJson || '{}');
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** A reply's text with every fenced block dropped (the edit guard's answer). */
function proseOutsideFences(reply: string): string {
  const kept: string[] = [];
  let fence: number | null = null;
  for (const line of reply.replace(/\r\n/g, '\n').split('\n')) {
    const ticks = /^(`{3,})/.exec(line)?.[1].length ?? 0;
    if (fence === null) {
      if (ticks > 0) {
        fence = ticks;
      } else {
        kept.push(line);
      }
    } else if (ticks >= fence && /^`+\s*$/.test(line)) {
      fence = null;
    }
  }
  return kept.join('\n').trim();
}

/** The tools that leave the machine among those a call offers. */
function offeredExternal(offered: readonly ToolSpec[]): ExternalToolSources {
  const names = new Set(offered.map((tool) => tool.name));
  return { webSearch: names.has('web_search'), webFetch: names.has('web_fetch'), servers: [...names].some((name) => name.startsWith('mcp__')) };
}

/** The vault tool the document part of the system prompt tells the model to call (ADR-0071). */
const VAULT_EDIT_TOOL = 'vault_edit';
/** req-817: the host offers the listing only where a call reaches a vault — the sign the right gave her one. */
const VAULT_LIST_TOOL = 'vault_list';
/** What the model reads when the owner opened another project while its turn runs. */
const TEMPLATES_ELSEWHERE = 'Error: the templates of this project cannot be reached now: another project was opened. Answer without them.';
/** req-611: the repository tool whose presence in the host's merged set says the four ride the call. */
const REPO_LIST_TOOL = 'repo_list';
/** The comment tool the open-comments block names (req-654a). */
const VAULT_COMMENTS_TOOL = 'vault_comments';
/**
 * req-675 (review M-4, prompt review F-2), req-699: what the answer to a reply leaves out. The owner
 * answered in a comment thread: she answers there and changes the text as tracked changes, she opens no
 * new review. Decided here, not by a prompt paragraph asking her to behave.
 */
const REPLY_EXCLUDED_TOOLS: readonly string[] = ['vault_comment_add', 'vault_drawing_change', 'vault_drawing_create'];
/**
 * req-698 (D11), req-829: what a review pass leaves out. It reads the document, proposes changes with
 * `vault_edit` — which a pass signed by a profile runs as suggestions only (the base refuses any other write) —
 * and opens comment threads; no whole-file write, no move or delete, no answer in or resolve of another thread.
 */
const REVIEW_EXCLUDED_TOOLS: readonly string[] = ['vault_write', 'vault_move', 'vault_delete', 'vault_comment_reply', 'vault_comment_resolve', 'vault_drawing_change', 'vault_drawing_create'];

/**
 * Whether the attached note can be changed with the vault tools: a note
 * of a vault the host's tools reach — one of the listed vaults (in a
 * workspace: the active workspace's sources) whose folder exists — or a
 * tab that was never saved. Not the app's own notes (chats, drafts), not
 * a note of a vault outside that list (a tab of another workspace: the
 * host's tool scope drops it, D-141), and not a file from outside the
 * vaults — that one carries its absolute path and no vault.
 */
function isToolTarget(
  note: { path: string; vaultId?: string },
  vaults: readonly { id: string; chatsDir?: string; exists?: boolean }[],
): boolean {
  const home = vaults.find((vault) => vault.id === note.vaultId);
  if (isAutoSavePath(note.path, home?.chatsDir ?? DEFAULT_CHATS_DIR)) {
    return false;
  }
  if (note.vaultId === undefined) {
    return !/^([a-zA-Z]:[\\/]|[\\/])/.test(note.path);
  }
  return home !== undefined && home.exists !== false;
}

/**
 * The effort level a turn names. The one the owner picked for the chat comes first; where nobody knows what the server
 * makes of a level (`picked`), nothing else is named. Drey changes the level of a chat by itself only with the note
 * that is open: every change makes the provider read the whole conversation anew.
 */
function turnEffort(use: EffortUse | undefined, picked: string | null | undefined, turn: EffortOccasion): EffortLevel | undefined {
  if (use === undefined) {
    return undefined;
  }
  const said = turn.ofProfile !== undefined && turn.ofProfile !== 'medium';
  return isEffortLevel(picked) ? picked : use === 'default' || said ? defaultEffort(turn) : undefined;
}

/** The counters of a turn as the chat note keeps them; `undefined` when the provider reported none. */
function turnUsageOf(usage: LlmChatResult['usage']): ChatTurnUsage | undefined {
  if (usage === undefined || (usage.inputTokens === undefined && usage.outputTokens === undefined)) {
    return undefined;
  }
  return {
    inputTokens: usage.inputTokens ?? 0,
    outputTokens: usage.outputTokens ?? 0,
    ...(usage.cacheReadTokens !== undefined ? { cacheReadTokens: usage.cacheReadTokens } : {}),
    ...(usage.cacheCreationTokens !== undefined ? { cacheCreationTokens: usage.cacheCreationTokens } : {}),
    ...(usage.rounds !== undefined ? { rounds: usage.rounds } : {}),
  };
}

/** A comment, a review and an errand are the default profile's, whatever the chat has. */
const ofDefault = ({ errand, reply, review }: AskRequest): boolean => errand !== undefined || reply !== undefined || review !== undefined;

/** What a chat keeps, also a profile that was deleted: nothing answers in its place until he picks another. */
export const keptProfile = ({ profile, pickedModel }: ChatNoteFrontmatter): TurnProfileRequest => ({ ...(profile === undefined ? {} : { profile }), ...(pickedModel === undefined ? {} : { model: pickedModel }) });

/** Nothing was sent, for a reason that stands in the catalog: the owner may read it wherever he wrote. */
export class AskRefused extends Error {}

export class ChatEngine {
  constructor(
    private readonly store: ChatNoteStore,
    private readonly getConfig: (as?: TurnProfileRequest) => MainAppSettings,
    private readonly chat: ChatFn,
    private readonly capabilities: () => LlmCapabilities,
    private readonly ports: ChatEnginePorts,
  ) {
    this.privateReads = new PrivateReads(store, (message) => ports.log?.(message, 'warn'));
    this.foreignReads = new ForeignReads(store, (message) => ports.log?.(message, 'warn'));
  }

  /**
   * The model (per provider and endpoint) whose endpoint refused a request
   * because tools were attached. Kept for the session: every further ask
   * to it goes out without tools and with a prompt that names none,
   * instead of paying for a refused request each time. Changing the
   * model, the provider or the endpoint asks afresh.
   */
  private refusedToolsKey: string | null = null;

  /** D-293: the chats a turn read a *Private* folder in, while their note does not say so. */
  readonly privateReads: PrivateReads;

  /** ADR-0152: what each chat read of text from others. */
  private readonly foreignReads: ForeignReads;

  /** What the engine remembers of a chat between turns (req-349): the messages as sent, the note as last seen. */
  private readonly sessions = new ChatSessions();

  /** The windows smaller than assumed, as their providers' refusals showed them. */
  private readonly windows = new LearnedWindows();

  private windowOf(config: MainAppSettings): number {
    return this.windows.of(ChatEngine.windowKey(config), contextWindowOf(config));
  }

  /** An entry he makes in Settings counts at once, so what was learned beside another one does not. */
  private static windowKey(config: MainAppSettings): string {
    return `${ChatEngine.toolsKey(config)} | ${contextWindowOf(config)}`;
  }

  /** req-842: the owner's prompt layers for a turn; a failed read leaves the defaults. */
  private async promptLayers(): Promise<readonly ComposedPrompt[]> {
    return (await this.ports.promptLayers?.().catch(() => null)) ?? [];
  }

  private static toolsKey(config: MainAppSettings): string {
    return [config.llm.provider, config.llm.baseUrl, config.llm.model].join(' | ');
  }

  private toolsRefused(config: MainAppSettings): boolean {
    return this.refusedToolsKey === ChatEngine.toolsKey(config);
  }

  private rememberToolsRefused(config: MainAppSettings): void {
    this.refusedToolsKey = ChatEngine.toolsKey(config);
  }

  /**
   * req-699: one turn at a time per chat note. A reply in a comment thread is answered in the note's
   * chat without the panel being there, so a composer turn and such an answer can meet on one chat:
   * the second waits for the first instead of both appending to the same file.
   */
  private readonly turns = new Map<string, Promise<unknown>>();

  /** `signal`: Stop. The generation under `taskId` is cancelled by its host; this ends what waits for the owner after it. */
  ask(request: AskRequest, taskId?: string, signal?: AbortSignal): Promise<ChatAskResult> {
    const chatPath = request.chatPath;
    if (chatPath === null) {
      // A new chat is held from the moment its note is there: a comment's answer finds it in the list at once.
      const opening: Promise<ChatAskResult> = this.askNow(request, { taskId, signal }, (created) => this.holdTurn(created, opening));
      return opening;
    }
    const before = this.turns.get(chatPath) ?? Promise.resolve();
    const turn = before.catch(() => undefined).then(() => this.askNow(request, { taskId, signal }));
    this.holdTurn(chatPath, turn);
    return turn;
  }

  /** Ends with the turns that run or wait on the chat; null: none does. */
  answering(chatPath: string): Promise<unknown> | null {
    return this.turns.get(chatPath) ?? null;
  }

  /** Writes into a chat between its turns: after those that run, before the next. */
  between(chatPath: string, write: () => Promise<void>): Promise<void> {
    const written = (this.answering(chatPath) ?? Promise.resolve()).then(write);
    this.holdTurn(chatPath, written);
    return written;
  }

  /** The profile a message runs with: of an errand, a reply or a review the default one; of a chat's, the one it names, else the chat's own. */
  async profileOf(request: AskRequest): Promise<TurnProfileRequest> {
    if (ofDefault(request)) {
      return {};
    }
    const kept = request.chatPath === null ? {} : keptProfile((await this.store.read(request.chatPath)).frontmatter);
    const profile = request.profile ?? kept.profile;
    const model = request.pickedModel === undefined ? kept.model : (request.pickedModel ?? undefined);
    return { ...(profile === undefined ? {} : { profile }), ...(model === undefined ? {} : { model }) };
  }

  /** Who answers the chat's next message, in words. Throws where its profile was deleted. */
  answers({ frontmatter }: Pick<ChatNoteView, 'frontmatter'>): string | undefined {
    const { llm, profile } = this.getConfig(keptProfile(frontmatter));
    const words = [...(profile === undefined || this.isDefault(profile) ? [] : [profile.name]), llm.modelName ?? llm.model ?? ''].filter((word) => word !== '');
    return words.length === 0 ? undefined : words.join(' · ');
  }

  /**
   * What the note keeps of the profile and the model the message was sent with. Also of the default one: another made the
   * default later must not answer a chat it was not picked for.
   */
  private profilePatch(request: AskRequest, profile: ProfileInForce | undefined, kept: ChatNoteFrontmatter): ChatNotePatch {
    const ofChat = !ofDefault(request) || kept.profile === undefined;
    return {
      ...(request.effort === undefined ? {} : { effort: request.effort }),
      ...(profile === undefined || !ofChat ? {} : { profile: profile.id }),
      ...(request.pickedModel === undefined ? {} : { pickedModel: request.pickedModel }),
    };
  }

  private isDefault(profile: ProfileInForce): boolean {
    return profile.id === this.getConfig({}).profile?.id;
  }

  /** Whether the model that answers the chat may read *Private* folders; null: the one of the default profile. */
  async mayReadPrivate(chat: string | null): Promise<boolean> {
    if (chat === null) {
      return readsPrivate(this.getConfig({}).llm);
    }
    const view = await this.store.read(chat).catch(() => null);
    return view !== null && this.chatReadsPrivate(view.frontmatter);
  }

  /** The next turn on `chatPath` waits for `turn`. */
  private holdTurn(chatPath: string, turn: Promise<unknown>): void {
    const settled: Promise<unknown> = turn.catch(() => undefined).finally(() => {
      if (this.turns.get(chatPath) === settled) {
        this.turns.delete(chatPath);
      }
    });
    this.turns.set(chatPath, settled);
  }

  private async askNow(asked: AskRequest, { taskId, signal: stop }: { readonly taskId?: string; readonly signal?: AbortSignal }, onCreated?: (chatPath: string) => void): Promise<ChatAskResult> {
    const config = this.getConfig();
    if (!config.llm.enabled) {
      throw new Error('Language models are off.');
    }
    // The one read point's reader (ADR-0141): the turn's connection — read once
    // here and passed down; nothing below reads `config.llm`'s flag again.
    const local = readsPrivate(config.llm);
    // What the turn carries is judged for this connection: it goes there or nowhere (`send` below).
    const judged = connectionKey(config.llm);
    // The conversation binding: a conversation that ever read a *Private* folder stays bound to connections allowed to
    // read one — a turn on any other is refused before anything is written or sent.
    const earlier = asked.chatPath === null ? null : await this.store.read(asked.chatPath);
    const bound = earlier !== null && (isBound(earlier) || this.privateReads.holds(earlier.meta.id));
    if (bound && !local) {
      throw new AskRefused(this.sentence(BOUND_KEY));
    }
    // req-817: the right of Pia's access inside a workspace (undefined outside one, decision 7); decision 8: a
    // file of an excluded folder is never pushed as text — not as the attached note, not as a reference file.
    // Point 11 of the access review: workspaces that cannot be read are no "no lists" — the ask fails closed (no vault
    // or repository tool, no retrieval, no file of a vault for a reader without the flag).
    const listed = this.ports.workspaces === undefined ? [] : await this.ports.workspaces().then((list) => list, () => null);
    const unreadable = listed === null;
    const workspaces = listed ?? [];
    const gate = vaultAccessOf(workspaces, local);
    // H3 (review round 4): what rides the turn by itself — the task list — is judged for the turn's own reader, the
    // workspaces read anew per lookup; lists that cannot be read fail the lookup closed.
    const turnAccess: TurnAccess = async () => vaultAccessOf(this.ports.workspaces === undefined ? [] : await this.ports.workspaces(), local);
    const activeVaultId = (await this.ports.activeVaultId?.().catch(() => null)) ?? null;
    // ADR-0141: the earlier turns' files and this turn's, judged at the read point where they really lie.
    const judge = this.ports.judgeRead ?? nameJudge(gate, unreadable);
    const vaults = await this.ports.listVaults();
    const binding = await bindTurn({ asked, earlier: earlier?.turns ?? [], mayReadPrivate: local, unreadable, gate, judge, activeVaultId, vaults, templateAt: (name) => templateAt(config.templates, name) });
    if (binding.refusal !== null) {
      throw new AskRefused(this.sentence(binding.refusal));
    }
    const request = config.profile?.web === false ? { ...binding.request, web: false } : binding.request;
    // ADR-0215: from a page outside Drey nothing of his notes, his code or a window of Drey is reached, nor sent again.
    const away = request.away === true;
    const held = away ? awayReplay(binding.held, earlier?.turns ?? []) : binding.held;
    // ADR-0181: read before anything is written, so a skill that is gone refuses the message instead of leaving it out.
    const picked = await pickedSkills(this.ports.skills, request.skills ?? (request.again === true || request.goOn === true ? skillsOfLastQuestion(earlier?.turns ?? []) : []), local);
    if (picked === null) {
      throw new AskRefused(this.sentence(SKILL_AWAY_KEY));
    }
    // ADR-0227: no message of his, but what came back from the agents he had sent out.
    const { back } = request;
    const reportsBack = back?.reports ?? [];
    const pickedPrivate = picked.some((skill) => skill.private) || reportsBack.some((report) => report.private);
    const names = namesOf(this.ports.assistantName?.(), config.assistant.name);
    const errand = request.errand === undefined ? null : await this.errandOf(request, { names, config, readable: !unreadable, foreign: async () => unreadable || foreignOf([await judgeOne(judge, { path: request.note!.path, vaultId: request.note!.vaultId ?? null }, local)]).length > 0 });
    // Whether this turn read a *Private* folder: what it carries and what the replay sends again, then every tool
    // result the host, the task list or the companion's journal reports so.
    let chatPath: string | null = null;
    // D-293: recorded in the chat's note before the model hears what was read, whatever becomes of the turn.
    const read = new TurnRead(binding.readPrivate || pickedPrivate, () => this.privateReads.record(chatPath!));
    const notePrivate = read.note;
    // Kept for a bound conversation: nothing of it leaves to a reader without the flag (build, memory, web, MCP).
    const boundNow = (): boolean => bound || read.private;

    // 1 · The chat note: continue the given one, or create one titled by
    // the first question.
    chatPath = request.chatPath;
    let created = false;
    if (chatPath === null) {
      chatPath = await this.store.create({
        text: request.question,
        provider: config.llm.provider,
        model: config.llm.modelName ?? config.llm.model,
        document: request.noteKey,
        ...(request.about === undefined ? {} : { about: request.about }),
      });
      created = true;
      onCreated?.(chatPath);
    }
    if (binding.readPrivate || pickedPrivate) {
      await read.note().catch(() => Promise.reject(new AskRefused(this.sentence(UNRECORDED_KEY))));
    }
    const view = earlier ?? (await this.store.read(chatPath));
    // ADR-0152: what the conversation read from others stays with it, for its text, or what was made of it, does too.
    const composed = await this.promptLayers();
    const foreign = await this.foreignReads.turn(chatPath, view.frontmatter.readForeign ?? []);
    const prompts = (await this.ports.promptSources?.(request.question, composed).catch((error: unknown) => {
      this.ports.log?.(`the prompt files were not checked for text from others: ${String(error)}`, 'warn');
      return [];
    })) ?? [];
    const lessons = await this.lessonsFor(request);
    await foreign.note([...binding.foreign, ...prompts, ...(lessons?.foreign ?? []), ...picked.flatMap((skill) => skill.foreign), ...reportsBack.flatMap((report) => report.foreign)]).catch(() => Promise.reject(new AskRefused(this.sentence(FOREIGN_UNRECORDED_KEY))));

    // req-675: what the owner did decides the tools and the rules of this call: a question or an instruction from the
    // composer, his reply in a comment thread (req-699; the thread rides the message), or a review pass he started with
    // *Review* (req-698; its hand-over rides the message).
    const reviewing = request.review !== undefined && request.review.trim() !== '';
    const action: PromptAction = errand !== null ? 'errand' : reviewing ? 'review' : request.reply !== undefined && request.reply.trim() !== '' ? 'reply' : 'ask';
    const caps = this.capabilities();
    const lines = (action === 'ask' || action === 'errand') && caps.tools && !this.toolsRefused(config) ? await this.skillLines(local) : [];
    const skills = new TurnSkills({ skills: this.ports.skills, mayReadPrivate: local, reads: { private: notePrivate, foreign: foreign.note } }, picked, lines);

    // 2 · The user turn (question + attachment PATHS; bodies ride the
    // message only) is persisted BEFORE the call — a crash leaves a
    // dangling question, which the replay pops.
    // ADR-0141: each with the vault it was read in, so a replay judges and reads it there again.
    const attachments: ChatNoteAttachment[] = recordedAttachments(request, activeVaultId);
    const userTurnIndex = view.turns.length;
    // H-a: the file the quoted selection came from rides the turn's meta, so replay and the mark judge it.
    // M-a: a turn that quotes none is stamped so — only an unstamped (older) turn's quote counts as unknown.
    const selection = selectionRecordOf(request);
    // D-313's reviews: the engine's own cut of a failed turn names what it appended — as the note reads it back, its
    // trailing link lines moved to the attachments — so a write meanwhile wins and its own turn is always cut.
    const question = request.selection !== undefined ? quoteSelection(request.selection, request.question) : request.question;
    const typed = typedOf(view.turns, request);
    const askedAt = formatDateTime(new Date());
    const userTurn: ChatNoteTurn = {
      role: 'user',
      at: askedAt,
      // req-810: what he answered from Pia's cards, so the cards show it; nothing when he typed freely.
      meta: { ...(request.answers !== undefined && request.answers.length > 0 ? { answers: request.answers } : {}), ...skills.meta(), selection, ...(typed === undefined ? {} : { typed }), ...lessonsToRecord(view.turns, lessons?.given ?? []) },
      text: question,
      attachments,
      tool: [],
      context: [],
      contextStatus: null,
      start: 0,
    };
    if (back === undefined) {
      await this.store.append(chatPath, userTurn, this.profilePatch(request, config.profile, view.frontmatter));
    }
    if (taskId !== undefined && back === undefined) {
      this.ports.onAsked?.(taskId, { chat: chatPath, at: askedAt, turn: userTurnIndex });
    }
    let discarded = false;
    const dropAsked = async (): Promise<void> => {
      if (back !== undefined) {
        return;
      }
      discarded = created && (await this.discardNew(chatPath));
      if (discarded) {
        return;
      }
      if ((await this.store.truncateFrom(chatPath, userTurnIndex, storedTexts(userTurn))) === 'moved') {
        this.ports.log?.(`chat ${chatPath}: the failed turn was not removed: the note changed after it was written`, 'warn');
      }
    };

    // 3 · Session-vs-replay: a provider-side session continues with just
    // the new turn; everything else full-replays from the note.
    // Only one that holds every turn so far and no file that is closed to this turn's reader now.
    const session = !away && caps.sessions && !created && view.frontmatter.provider === config.llm.provider && ownLastAnswer(view.turns) ? view.frontmatter.session : null;
    const resume = session !== null && this.sessions.mayResume(chatPath, session, held.refused);
    let resumed = false;

    // The tool groups (ADR-0063): one switch each, read per ask.
    const groups = config.tools;
    const answerOnly = request.note === null;
    // The turn's vaults (`TurnRequest.vaults`: every vault of the workspace in front — the Vault chip that chose among
    // them was removed, owner 2026-12-20), resolved against the REGISTRY. They bound what the vault tools may read AND
    // change (ADR-0071; the host enforces it where a tool runs). A model reads notes through these tools only.
    const activeVault = vaults.find((vault) => vault.active) ?? null;
    // A reply and a review pass answer for the attached note: their tools reach it and nothing beside it, whatever
    // vaults the rights name. Its own right is judged by the host as in every call.
    const oneNote = action === 'reply' || action === 'review';
    const noNotes = oneNote || away;
    const targets = noNotes ? [] : targetsOf(vaults, request.vaultIds);
    const activeInScope = targets.length === 0 || activeVault === null || targets.includes(activeVault.id);
    // What rides this call (ADR-0071). The prompt is built from exactly
    // these, so it never names a tool the model does not get: a provider
    // without a tool loop gets none, and so does a model whose endpoint
    // refused the tools on an earlier ask of this session.
    const canCall = caps.tools && !this.toolsRefused(config);
    // Point 11: no vault or repository tool runs while the access lists cannot be read.
    const vaultCall = canCall && !unreadable;
    // The vault tools ride every ask that reaches a vault (ADR-0071): list, search, read — over exactly the turn's
    // vaults, plus the changing tools when the vault group allows writing. A turn that reaches none (a reply in a
    // thread, a review pass) has no way into the vault beyond what is attached to the question.
    const vaultOn = targets.length > 0 && vaultCall;
    // req-817: inside a workspace the gate of Pia's access decides the reach — the host offers the vault set
    // wherever the right names a vault (decision 4); her reach stands in the prompt, names only.
    const access = vaultCall && !noNotes ? gate : undefined;
    const reach = access === undefined ? undefined : accessReach(access, new Map(vaults.map((vault) => [vault.id, vault.name])));
    const vaultReach = vaultOn || access !== undefined;
    // The attached note is changed with the same tools (ADR-0071): it is
    // in their scope whatever the turn's vaults are, and the host puts a change
    // into its open tab — a tab that was never saved included (`vaultId:
    // null`: it exists in the editor only). Not an app-owned note (a chat,
    // a draft) and not a file outside the vaults — those keep the
    // whole-document reply form, as does a call without a tool loop.
    const note = request.note;
    const noteFile =
      vaultCall && note !== null && isToolTarget(note, vaults)
        ? { vaultId: note.vaultId ?? null, path: note.path }
        : null;
    // req-654a: the open comments ride every turn on a saved note that has them (a count and a
    // rule in the user message), not only a Revise — read once per turn.
    const openComments =
      noteFile !== null && noteFile.vaultId !== null && this.ports.openCommentCount !== undefined
        ? await this.ports.openCommentCount(noteFile.path, noteFile.vaultId).catch(() => 0)
        : 0;
    const waiting = await waitingBeside(this.ports, note, {
      judge: (file) => judgeOne(judge, file, local),
      notePrivate,
      noteForeign: foreign.note,
    });
    // What the tools did to the note in this turn, in order.
    const changed = new TurnChanges();
    const callVaults = new CallVaults();
    // ADR-0204: only where he sees the chat, for a call may wait for his click.
    // ADR-0227: only his own hand gives an order, so what she starts by herself never makes her answer again.
    const order: OrderedBy | null = back === undefined && isHisOwn(request) ? { at: askedAt, ...(away ? { away: true as const } : {}) } : null;
    const abilities = action === 'ask' ? new AbilityTurn(guidesReadIn(view.turns), pointedAt(view.turns, attachments), (done) => this.ports.abilityRan?.(chatPath, done, order)) : null;
    const attachedAt = noteFile === null ? null : { vaultId: noteFile.vaultId ?? '', path: noteFile.path };
    const noteChanges = (): readonly TurnChange[] => (attachedAt === null ? [] : changed.of(attachedAt.vaultId, attachedAt.path));
    // External tools (ADR-0063): web_search, web_fetch and the user's MCP
    // servers -- what Settings switched on, and only while the Web chip
    // of this question is on, and only where
    // the provider runs a tool loop at all -- otherwise the prompt would
    // promise tools that are not there.
    const connected = externalToolSources(groups);
    const external = away ? { ...connected, servers: false } : connected;
    const externalOn =
      canCall &&
      request.web &&
      (external.webSearch || external.webFetch || external.servers || this.ports.abilitiesReachWorld?.() === true);
    // The tasks tool rides every ask when a task provider exists
    // (SDK 1.11) and its group is on — and the scope does not exclude the
    // active vault (its index reads ONLY the active vault, so a scoped ask
    // must not attach it: its results would masquerade as an answer about
    // the scoped vaults).
    const tasksTool =
      noNotes || unreadable || !groups.tasks.enabled || !activeInScope ? null : this.ports.tasksTool(turnAccess, notePrivate, new Set(vaults.map((vault) => vault.id)), foreign);
    // The template tools ride every ask too (SDK 1.14) while
    // their group is on; whether a write asks first is the group's rule.
    // Same scope rule as the tasks tool: they read the active vault only.
    const templateTools =
      noNotes || errand !== null || back !== undefined || !groups.templates.enabled || !activeInScope ? null : this.ports.templateTools(turnAccess, notePrivate, local, { bound: boundNow, foreign });
    const skillDraft = !canCall || noNotes || errand !== null || back !== undefined || unreadable || groups.vault.write === 'off' ? null : (this.ports.skillDraft?.(turnAccess, local, { bound: boundNow, foreign }) ?? null);
    const skillOpen = action === 'ask' && note !== null && (await isSkillNote(this.ports.skills, note, local));
    // req-551: a request for a ticket, a run or an errand reaches crew_request, whose answer is the crew's own
    // sentence for it. Without a crew plugin there is no sentence, and neither the tool nor its line.
    // req-684: where a crew exists, "build it" reaches the `build` tool, which starts the analysis at once
    // (no card, no question: it changes nothing) — the attached note, a note the owner names, or a plain order.
    const rightsNow = (): RightsNow => ({ notes: this.getConfig().tools.vault.write, plugin: request.crewPlugin === undefined || this.ports.mayUse?.(request.crewPlugin) !== false });
    const crewUsable = rightsNow().plugin;
    const crewSentence = canCall && errand === null && crewUsable ? request.crewAnswer : undefined;
    const buildPort = canCall && errand === null && crewUsable && request.crew === 'elsewhere' ? this.ports.build : undefined;
    let buildStarted: ChatBuildMeta | undefined;
    const attachedNote = note !== null && typeof note.vaultId === 'string' ? { vaultId: note.vaultId, path: note.path } : null;
    const promptMode = answerOnly ? 'answer' : 'ask';
    // req-746: Pia proposes a view on a card. The lists she may name are this call's: the renderer's facts and the
    // files of this conversation; a composer turn only — a reply in a thread proposes nothing.
    const viewPort = canCall && action === 'ask' && request.views !== undefined ? this.ports.proposeView : undefined;
    const seenFiles = new SeenFiles();
    let viewProposed: ChatViewMeta | undefined;
    const viewSpec = viewPort !== undefined && request.views !== undefined ? proposeViewSpec(request.views) : null;
    if (viewSpec !== null) {
      seenInConversation(seenFiles, view.turns, request);
    }
    // ADR-0224: only in answer to his own message, and only in the window it came from: a page outside Drey, a plugin, a
    // schedule and what she says by herself name none.
    const opensIn = canCall && action === 'ask' && !away && abilities !== null && this.ports.opener !== undefined && request.window !== undefined && isHisOwn(request) ? { windowId: request.window, opener: this.ports.opener } : null;
    // req-810: Pia asks on a card — in every chat on a note, on a composer turn only (a reply in a thread asks nothing).
    const questionTool = canCall && action === 'ask' ? QUESTION_SPEC : null;
    const questions = new AskedQuestions();
    // A report is asked about on a card whatever the rule for new notes says; where the Assistant may not write, it stays in the chat.
    const filing = action === 'ask' && vaultOn && groups.vault.write !== 'off' ? this.ports.filing?.() : undefined;
    const inReach = vaults.filter((vault) => targets.includes(vault.id));
    const reports = filing === undefined ? null : new ReportDesk({ filing, mayReadPrivate: local, vaults: inReach, turn: `r${Date.now().toString(36)}` });
    // What stands of Pia's memory rides every call but a review's; she keeps and forgets only where he sees the row.
    const remembered = action === 'review' ? null : await memoryOfTurn(this.ports, { mayReadPrivate: local && !away });
    const memory =
      remembered === null || action !== 'ask' || !canCall || oneNote || back !== undefined
        ? null
        : new MemoryDesk({ ...remembered, messages: () => ownWords([...view.turns, userTurn]), workedIn: callVaults.workedIn, private: boundNow, notePrivate, foreign: foreign.sources, turn: `m${Date.now().toString(36)}` });
    // A chat turn that cannot search the web can say that it would have had to. Never in a private conversation: no press opens the web there.
    const webMissing = (): boolean => canCall && !noNotes && back === undefined && !(request.web && external.webSearch) && !boundNow();
    let needsWeb = false;
    const pages = new TurnPages();
    // req-581: the system message's fixed parts (ADR-0071) as layers. They are not joined here:
    // the one context assembler builds the message (`buildNotePrompt`), the companion's layers first.
    // `withTools: false` is the same question for a model that turned out to take no tools:
    // nothing attached, nothing promised.
    // D-141: the document part names vault_edit, so it rides only a call whose host really offers
    // that tool (`offered`, when the host reports its merged set) — never on the engine's word alone.
    // An external tool likewise: a server that is switched on and not connected offers none, so it is not named.
    const externalNamed = (offered?: readonly ToolSpec[]): boolean => externalOn && Object.values(offered === undefined ? external : offeredExternal(offered)).includes(true) && !boundNow();
    const webClosed = (withTools: boolean): WebClosed | null =>
      !withTools ? 'no-tools' : boundNow() ? 'private' : oneNote ? 'note-only' : request.web ? null : 'button';
    const systemInput = (withTools: boolean, offered?: readonly ToolSpec[]): SystemPromptInput => ({
      mode: promptMode,
      ...(away ? { away: true as const } : {}),
      action,
      // req-700: the note's own frontmatter decides — no setting, no plugin asked.
      ...(note !== null && errand === null && isConceptNote(note.body) ? { concept: true } : {}),
      tools: withTools
        ? {
            ...(vaultOn || (access !== undefined && (offered === undefined || offered.some((tool) => tool.name === VAULT_LIST_TOOL)))
              ? { vault: { write: back === undefined ? groups.vault.write : ('off' as const), ...(offered?.some((tool) => tool.name === VAULT_LOOK_TOOL) === true ? { look: true as const } : {}) } }
              : {}),
            ...(tasksTool !== null ? { tasks: true } : {}),
            ...(templateTools !== null ? { templates: { write: templateRule(groups) } } : {}),
            ...(crewSentence !== undefined ? { crew: true } : {}),
            ...(buildPort !== undefined ? { build: true } : {}),
            ...(viewSpec !== null ? { views: true } : {}),
            ...(questionTool !== null ? { question: true } : {}),
            ...(reports !== null ? { report: true } : {}),
            ...(webMissing() ? { needsWeb: true } : {}),
            ...(skillDraft !== null ? { skillDraft: true } : {}),
            // req-698: a review pass reads its document and opens threads on it — nothing else of the vault set.
            ...(action === 'review' && noteFile !== null ? { review: true } : {}),
            ...(externalNamed(offered) ? { external: offered === undefined ? external : offeredExternal(offered) } : {}),
            // req-611: named only where the host offers them — a workspace with a repository on this device (ADR-0071).
            ...(offered !== undefined && offered.some((tool) => tool.name === REPO_LIST_TOOL) ? { repos: true } : {}),
          }
        : {},
      ...(withTools && action !== 'review' && noteFile !== null && (offered === undefined || offered.some((tool) => tool.name === VAULT_EDIT_TOOL))
        ? {
            // A long one is read by name where `vault_read` rides too; a tab that was never saved has no name in the vault.
            document: { path: noteFile.path, named: note !== null && documentNamed(note, noteFile.vaultId !== null) && (offered === undefined || offered.some((tool) => tool.name === VAULT_READ_TOOL)) },
          }
        : {}),
      vaults,
      scopeVaultIds: targets.length > 0 ? targets : null,
      web: { ready: external, closed: webClosed(withTools) },
      guides: withTools ? guidesOffered(offered, this.ports.guides) : [],
      skills: withTools ? skills.lines : [],
      ...(skillOpen ? { skillOpen: true } : {}),
      ...(reach !== undefined ? { reach } : {}),
    });
    // req-674: what the owner changed in the document since Pia's last turn in this chat, against
    // the text that turn saw — before the document, so she need not find it. A resumed session gets
    // it too (the old catch-up line is gone). Read once per turn, so a retry sends the same.
    const seenVaultId = note !== null && this.ports.seenDocuments !== undefined ? activeVaultId : null;
    const seen = seenVaultId !== null ? await this.ports.seenDocuments?.read(seenVaultId, chatPath).catch(() => null) ?? null : null;
    // A chat cut back since no longer holds the turn that saw it: nothing to compare with.
    const seenHere = seen !== null && seen.turns !== undefined && seen.turns > view.turns.length ? null : seen;
    const isDrawing = note !== null && drawingFormat(note.path) !== null;
    const changes = note !== null && !isDrawing && seenHere !== null && seenHere.path === note.path ? sectionChangesBlock(note.path, seenHere.text, note.body) : null;
    // The user message (req-349).
    // req-810: what she asked on cards last time and what he answered from them rides this call's message — never the history,
    // which holds the questions in her turn and the answers in his.
    const lastTurn = view.turns.filter((turn) => !isUnasked(turn)).at(-1);
    const questionsLine =
      back === undefined && lastTurn !== undefined && lastTurn.role === 'assistant' && lastTurn.meta.questions !== undefined ? questionsBlock(lastTurn.meta.questions, request.answers ?? []) : null;
    // A review's hand-over is Drey's text inside the owner's message: his wording goes in here, before his note joins it.
    const outgoing = request.review === undefined ? request : { ...request, review: withLayeredPrompts(request.review, composed) };
    // What the call whose answer stands named instead of carrying: the model read it itself, or never saw it.
    let naming: Naming = CARRIED;
    let sent = outgoing;
    /** The PDFs this model cannot open: said under the answer like an image it does not take. */
    let unread: readonly RefusedAttachment[] = [];
    // req-581: what the companion brings to this turn: its layers, or the seed identity where
    // no provider offers her. Read once per turn, so a retry sends what the first call sent.
    // A review pass is the reviewer's and a concept the architect's: whoever answers in the chats stays out of both.
    const ownRole = action === 'review' || (promptMode === 'ask' && errand === null && note !== null && isConceptNote(note.body));
    const brought = ownRole ? await this.instructionsRide() : await this.companionOf(notePrivate);
    // The memory is Drey's: what a plugin still brings of its own stays out, so nothing stands twice.
    const companion = remembered === null ? brought : withoutOwnMemory(brought);
    // req-581: what the assembler built for the call whose answer stands — the turn manifest's layer half.
    let built: { readonly assembly: AssemblyManifest; readonly offered: readonly string[] } | undefined;
    // req-581: the companion's tools (the journal's `journal_read`) ride a call that takes tools.
    // The journal and her memory lie outside the note, so a run for one note has none of them.
    const companionTools = companion.call !== null && !noNotes && errand === null ? companion.tools : [];

    let images = NO_IMAGES;
    let imagesMade = false;
    /** How things stand with what other plugins added; null: not read yet. */
    let standing: string | null = null;
    /** The pages of attached scans, for the calls that take no tools. */
    let scans = NO_SCANS;
    const clock = new TurnClock();
    const effort = turnEffort(caps.effort, request.effort === undefined ? view.frontmatter.effort : request.effort, { review: action === 'review', concept: errand === null && note !== null && isConceptNote(note.body), ofProfile: config.profile?.effort });
    const abilityRequest = (signal: AbortSignal | undefined): Omit<AbilityRequest, 'workspaceId'> => ({ vaultIds: targets, mayReadPrivate: local, ...(config.profile === undefined ? {} : { profile: config.profile.id }), ...(away ? { away: true as const } : {}), signal: signal ?? new AbortController().signal });
    const options = (useSession: boolean, withTools: boolean) => ({
      taskId,
      promptCache: true,
      ...(away ? { away: true as const } : {}),
      ...(effort === undefined ? {} : { effort }),
      // D-108: the output-limit setting rides the assistant's calls too —
      // a thinking model spends the cap on its reasoning first, and the
      // provider's own fallback (4096 on the Anthropic dialect) cut the
      // reply before the answer began. `null` = the shared default.
      maxOutputTokens: config.llm.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
      // The scope comes from the REGISTRY-resolved targets; a question that names none reaches the vaults the rights
      // name. A turn that reaches no vault has an empty scope: the tools then reach the attached note and nothing else.
      ...(withTools && (vaultReach || noteFile !== null)
        ? { vaultTools: true, vaultToolsScope: vaultOn ? targets : Object.keys(access?.vaults ?? {}) }
        : {}),
      ...(withTools && (vaultReach || noteFile !== null) && action === 'reply' ? { vaultToolsExclude: REPLY_EXCLUDED_TOOLS } : {}),
      ...(withTools && (vaultReach || noteFile !== null) && action === 'review' ? { vaultToolsExclude: REVIEW_EXCLUDED_TOOLS } : {}),
      ...(withTools && back !== undefined ? { vaultToolsExclude: [...CHANGING_TOOL_NAMES] } : {}),
      // ADR-0186: he sees every picture that went out under its step; a review pass has no steps to show it.
      ...(withTools && action !== 'review' ? { vaultToolsPictures: true as const } : {}),
      // req-698: a review pass signs its threads with its profile.
      ...(request.author !== undefined ? { vaultToolsAuthor: request.author } : {}),
      ...(withTools && noteFile !== null && note !== null ? { vaultToolsFiles: [naming.document ? noteFile : { ...noteFile, text: note.body }] } : {}),
      // What he asks for in the composer is written at once; the answer in a comment thread and a review pass propose.
      ...(withTools && action === 'ask' ? { vaultToolsChanges: 'write' as const } : {}),
      ...(withTools && errand !== null && request.errand !== undefined ? { vaultToolsErrand: request.errand } : {}),
      ...(withTools ? { onVaultChange: (change: TurnChange) => changed.add(change) } : {}),
      ...(withTools && externalOn ? { externalTools: true } : {}),
      // ADR-0177: only where he sees the turn: not in a comment thread, not in a review, not in a run for one note.
      ...(withTools && externalOn && (action === 'ask' || action === 'errand') && !noNotes && taskId !== undefined
        ? {
            webTabs: {
              chat: chatPath,
              typed: () => typedMessages(view.turns, request),
              broughtTabs: foreign.broughtTabs,
              page: (page: WebTabPage): void => {
                const call = pages.at(page);
                if (call !== null) {
                  this.ports.onPage?.(taskId, call, page);
                }
              },
            },
            ...(action === 'ask' && this.ports.askForPicture !== undefined
              ? {
                  askForPicture: async (question: WebPictureQuestion, stop?: AbortSignal): Promise<boolean> => {
                    const call = pages.running();
                    return call !== null && (await this.ports.askForPicture!({ taskId, call }, question, stop));
                  },
                }
              : {}),
          }
        : {}),
      // The conversation binding: the host reports a vault-set or repository call that let through a *Private* folder.
      ...(withTools ? { vaultToolsReadPrivate: notePrivate, vaultToolsWorkedIn: callVaults.workedIn, vaultToolsBound: boundNow, vaultToolsReadForeign: foreign.heard, vaultToolsForeign: foreign.sources } : {}),
      // M3: the web and the MCP servers take no call in a bound conversation.
      ...(withTools && externalOn ? { vetExternalCall: () => (boundNow() ? EXTERNAL_BOUND : null) } : {}),
      // req-611: the repository tools ride every call that takes tools; the host attaches them only
      // while the open workspace lists a repository on this device, so a notes-only install gets none.
      ...(withTools && !unreadable && !noNotes ? { repoTools: true } : {}),
      // req-883: every tool group a plugin registered for chats rides an ask that takes tools; a reply in a comment
      // thread and a review pass take none — they answer about the document (as the view and question tools).
      ...(withTools && !noNotes ? { toolGroups: 'all' as const } : {}),
      // ADR-0175: a comment may ask for a tag or a task too; a review pass changes neither.
      ...(withTools && action !== 'review' ? { guides: true as const } : {}),
      ...(withTools && abilities !== null ? { abilities } : {}),
      // req-677, D-155: crew_request's sentence ends the turn word for word — the model gets no round to add promises.
      ...(withTools && crewSentence !== undefined ? { finalTools: [CREW_REQUEST_TOOL_NAME] } : {}),
      // The round budget is the user's (`tools.maxRounds`, applied by the host).
      ...(!withTools
        ? {}
        : tasksTool !== null || templateTools !== null || crewSentence !== undefined || buildPort !== undefined || viewSpec !== null || opensIn !== null || questionTool !== null || reports !== null || memory !== null || webMissing() || skills.lines.length > 0 || skillDraft !== null || companionTools.length > 0
            ? {
                tools: [
                  ...ownTools([
                    ...(templateTools !== null ? templateTools.specs : []),
                    ...(tasksTool !== null ? [tasksTool.spec] : []),
                    ...(crewSentence !== undefined ? [crewRequestSpec(buildPort !== undefined)] : []),
                    ...(buildPort !== undefined ? [BUILD_SPEC] : []),
                    ...(viewSpec !== null ? [viewSpec] : []),
                    ...(opensIn !== null ? [opensIn.opener.spec()] : []),
                    ...(questionTool !== null ? [QUESTION_SPEC] : []),
                    ...(reports !== null ? [FILE_REPORT_SPEC] : []),
                    ...(memory !== null ? MEMORY_SPECS : []),
                    ...(webMissing() ? [NEEDS_WEB_SPEC] : []),
                    ...(skills.lines.length > 0 ? [skills.spec] : []),
                    ...(skillDraft !== null ? [skillDraft.spec] : []),
                  ], rightsNow()),
                  ...companionTools,
                ],
                onToolCall: async (name: string, argsJson: string, signal?: AbortSignal) => {
                  const refused = companionTools.some((tool) => tool.name === name) ? null : ownToolRefusal(name, rightsNow());
                  if (refused !== null) {
                    return refused;
                  }
                  if (templateTools !== null && templateTools.names.has(name)) {
                    // The library read is the one of the project in front: after a switch that is another project's.
                    const own = activeVault?.id ?? null;
                    const inFront = this.ports.vaultInFront === undefined ? own : await this.ports.vaultInFront();
                    if (inFront !== own) {
                      return TEMPLATES_ELSEWHERE;
                    }
                    if (own !== null) {
                      callVaults.workedIn(own);
                    }
                    return templateTools.run(name, argsJson, signal);
                  }
                  if (crewSentence !== undefined && name === CREW_REQUEST_TOOL_NAME) {
                    return Promise.resolve(crewSentence);
                  }
                  if (buildPort !== undefined && name === BUILD_TOOL_NAME) {
                    // Point 9: nothing of a bound conversation is handed to the crew.
                    if (boundNow()) {
                      return Promise.resolve(BUILD_BOUND);
                    }
                    const asked = buildRequestOf(argsJson, attachedNote);
                    if (typeof asked === 'string') {
                      return Promise.resolve(asked);
                    }
                    // ADR-0152: a text from others may have dictated the order; he sees all of it before Crew does.
                    const refused = await this.refusedBuild(asked, foreign.sources(), signal);
                    if (refused !== null) {
                      return refused;
                    }
                    return buildPort(asked, signal).then((outcome) => {
                      buildStarted = outcome.ok ? buildMetaOf(asked, outcome) : buildStarted;
                      return buildResultText(asked, outcome);
                    });
                  }
                  if (viewPort !== undefined && name === PROPOSE_VIEW_TOOL_NAME) {
                    const asked = viewAskOf(argsJson, seenFiles);
                    if (typeof asked === 'string') {
                      return Promise.resolve(asked);
                    }
                    return viewPort({ label: asked.label, layout: asked.layout }, signal).then((verdict) => {
                      viewProposed = verdict.ok ? viewMetaOf(asked, verdict) : viewProposed;
                      return viewResultText(verdict);
                    });
                  }
                  if (opensIn !== null && abilities !== null && name === OPEN_TOOL_NAME) {
                    return opensIn.opener.run(argsJson, { windowId: opensIn.windowId, request: abilityRequest(signal), onDone: abilities.onDone });
                  }
                  if (questionTool !== null && name === QUESTION_TOOL_NAME) {
                    // req-810: the call returns at once; the turn keeps the question for the card under its answer, and sends one with gaps back.
                    return Promise.resolve(questions.ask(argsJson));
                  }
                  if (name === SKILL_READ_TOOL && skills.lines.length > 0) {
                    return skills.read(argsJson);
                  }
                  if (skillDraft !== null && name === SKILL_DRAFT_TOOL) {
                    return skillDraft.run(argsJson, signal, ({ vaultId, path, after }) => {
                      callVaults.workedIn(vaultId);
                      changed.add({ vaultId, path, before: '', after, created: true });
                    });
                  }
                  if (reports !== null && name === FILE_REPORT_TOOL) {
                    return reports.run(argsJson);
                  }
                  if (memory !== null && MEMORY_TOOLS.has(name)) {
                    return memory.run(name, argsJson, signal);
                  }
                  if (name === NEEDS_WEB_TOOL_NAME && webMissing()) {
                    needsWeb = true;
                    return NEEDS_WEB_RESULT;
                  }
                  if (companion.call !== null && companionTools.some((tool) => tool.name === name)) {
                    // M2: her memory reaches every model — no memory line is proposed from a bound conversation.
                    if (name === COMPANION_PROPOSE_TOOL && boundNow()) {
                      return Promise.resolve(MEMORY_LINE_BOUND);
                    }
                    return companion.call(name, argsJson);
                  }
                  return tasksTool !== null && name === tasksTool.spec.name
                    ? tasksTool.run(argsJson, signal)
                    : Promise.resolve(`Error: there is no tool "${name}" in this call.`);
                },
              }
            : {}),
      ...(withTools
        ? {
            onToolEvent: (event: ToolCallEvent) => {
              clock.tool();
              pages.heard(event);
              // req-746: a path a call names is a file she has seen, for a view she proposes later in this turn.
              if (event.phase === 'start') {
                callVaults.started(event);
                abilities?.started(event);
                seenFiles.add(event.argsJson);
              }
              if (taskId !== undefined) {
                this.ports.onToolEvent(taskId, event);
              }
            },
          }
        : {}),
      ...(useSession && view.frontmatter.session !== null
        ? { sessionRef: view.frontmatter.session }
        : {}),
      ...(images.attachments.length + scans.attachments.length > 0 ? { attachments: [...images.attachments, ...scans.attachments] } : {}),
      ...(taskId !== undefined ? { onDelta: (text: string) => this.ports.onDelta(taskId, text) } : {}),
      onReasoning: (text: string) => {
        clock.reasoning();
        if (taskId !== undefined) {
          this.ports.onReasoning(taskId, text);
        }
      },
    });

    // req-581: the messages of one call, built by the one context assembler (`buildNotePrompt`) —
    // The companion's layers first, the assistant's parts, the replayed conversation, the owner's turn. A
    // provider-side session continues with the system message and the new turn alone.
    /** The window beside the pictures, which ride the call and not the messages. */
    const windowTaken = (): number => Math.max(0, this.windowOf(config) - (images.attachments.length + scans.attachments.length) * PICTURE_TOKENS);
    // All of them together may take what the answers of its tools may: a quarter of the window.
    const reportCut = Math.min(TOOL_RESULT_MAX_CHARS, Math.floor(this.windowOf(config) / Math.max(1, reportsBack.length)));
    const reportsKept = reportEntries(reportsBack, (text) => capResult(text, 0, reportCut));
    const buildMessages = async (useSession: boolean, withTools: boolean): Promise<ChatMessage[]> => {
      const callOptions = options(useSession, withTools);
      // The tools as the host merges them for this call: the budget is taken against their definitions.
      const merged = this.ports.toolSpecs?.(callOptions);
      const offered = merged ?? ((callOptions as { tools?: readonly ToolSpec[] }).tools ?? []);
      const prompt = systemInput(withTools, merged);
      naming = action === 'review' ? CARRIED : namingOf({ withTools, offered: merged, document: prompt.document, request: outgoing, vaults: vaultOn ? targets : Object.keys(access?.vaults ?? {}) });
      ({ request: sent, naming, refused: unread } = withoutUnread(outgoing, naming, scans));
      const { label } = naming;
      const asks = errand !== null && note !== null ? errandBlock(note, errand, names) : action === 'ask' ? openErrands([...(note === null ? [] : [note]), ...sent.extraFiles], names) : '';
      const userBody = [`${buildAskUserMessage(sent, { at: userTurn.at, changes, questions: questionsLine, naming, skills: skillsBlock(picked), reports: reportsText(reportsKept) })}${waiting}${standing}`, ...(asks === '' ? [] : [asks])].join('\n\n');
      const replay = useSession
        ? []
        : (
            await buildReplayMessages(
              view.turns,
              (path, turn) => (isPdfPath(path) ? Promise.resolve(PDF_NAMED) : this.ports.readVaultText(path, held.vaultOf(turn, path))),
              {
                ...(away ? {} : { sent: this.sessions.sentMessages(chatPath, withTools) }),
                wholeResults: knownContextWindow(config.llm, config.llm.model) !== null,
                skillsClosed: held.skillsClosed,
                stepsClosed: held.stepsClosed,
                ...(note !== null ? { documentPath: note.path } : {}),
                closed: held.closed,
                quoteClosed: held.quoteClosed,
                filedOpen: held.filedOpen,
                named: (turn, path) => label(path, held.vaultOf(turn, path)),
              },
            )
          ).messages;
      const assembly = buildNotePrompt({
        prompt,
        // A layer that names a tool rides only a call that offers that tool (ADR-0071).
        companion: [
          ...profileLayer(config.profile),
          ...companion.layers.filter((layer) => layer.tool === undefined || offered.some((tool) => tool.name === layer.tool)),
          ...(remembered === null ? [] : [memoryLayer(remembered.standing, memory !== null && withTools)]),
        ],
        ...(companion.instructions === undefined ? {} : { instructions: companion.instructions }),
        ...(lessons === null ? {} : { lessons: lessons.layer }),
        history: historyTurnsOf(replay),
        // req-654a: the block names vault_comments, so it rides only a call that offers it (ADR-0071).
        // req-675, req-699: not on a reply — its thread rides the message already (prompt review F-3).
        userBody:
          withTools && action === 'ask' && openComments > 0 && noteFile !== null && (merged === undefined || merged.some((tool) => tool.name === VAULT_COMMENTS_TOOL))
            ? `${userBody}

${openCommentsBlock(noteFile.path, openComments)}`
            : userBody,
        budget: {
          contextTokens: windowTaken(),
          maxOutputTokens: (config.llm.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS) + toolRoomOf(config, withTools),
          tools: offered,
        },
        ...(knownContextWindow(config.llm, config.llm.model) === null ? {} : { again: againOf(offered) }),
      });
      built = { assembly: assembly.manifest, offered: offered.map((tool) => tool.name) };
      return withLayers(assembly.prompt.messages, composed);
    };

    // 4 · One call (one full-replay retry when a resumed session went stale).
    const startedAt = Date.now();
    /** req-581: the turn's manifest — answered, failed or cancelled, once its prompt was built. */
    const writeManifest = async (ended: Date, called: readonly string[], usage: LlmUsage | undefined): Promise<void> => {
      // Written for a chat that was removed too: its cost counts.
      await this.writeManifest(activeVaultId, chatPath, config, built, new Date(startedAt), ended, called, usage);
      if (discarded && activeVaultId !== null) {
        await this.ports.discarded?.(chatPath, activeVaultId);
      }
    };
    const send = async (useSession: boolean, withTools: boolean): Promise<LlmChatResult> => {
      // Read here, so a stop ends it like the answer, and once per turn, so a retry sends the same.
      standing ??= abilities === null ? '' : await this.standing(request.things ?? [], abilityRequest(stop), { notePrivate, noteForeign: foreign.note });
      // Here, where a stop ends the turn like one during the answer: a model never shown a picture is asked first.
      if (!imagesMade) {
        images = await turnImages(this.ports, request, caps.imageAttachments, taskId);
        imagesMade = true;
      }
      if ((caps.pdfAttachments === true || (!withTools && caps.imageAttachments)) && scans === NO_SCANS) {
        scans = await turnScans(this.ports, outgoing.extraFiles, Math.max(0, MAX_WITH_SCANS - images.attachments.length), { taskId, whole: caps.pdfAttachments === true });
      }
      const messages = await buildMessages(useSession, withTools);
      if (connectionKey(this.getConfig().llm) !== judged) {
        throw new AskRefused(this.sentence(CONNECTION_CHANGED_KEY));
      }
      return this.chat(messages, options(useSession, withTools));
    };
    /** Sent once more with about half the chat where the model's window turned out smaller than assumed; an answer that began is kept as it is. */
    const sendWhole = async (withTools: boolean): Promise<LlmChatResult> => {
      try {
        return await send(false, withTools);
      } catch (err) {
        if (isAbort(err) || built === undefined || !windowExceeded(err)) {
          throw err;
        }
        this.windows.learn(ChatEngine.windowKey(config), this.windowOf(config), built.assembly, err);
        if (partialOf(err) !== null) {
          throw err;
        }
        return send(false, withTools);
      }
    };
    const callOnce = async (withTools: boolean): Promise<LlmChatResult> => {
      try {
        resumed = resume;
        return await (resume ? send(true, withTools) : sendWhole(withTools));
      } catch (err) {
        if (resume && !isAbort(err) && partialOf(err) === null) {
          resumed = false;
          return sendWhole(withTools);
        }
        throw err;
      }
    };
    let result: LlmChatResult;
    let brokeOff: string | undefined;
    try {
      result = await callOnce(canCall);
      // The endpoint refused the tools and answered without them — to a
      // prompt that described them. Ask again with a prompt that fits, and
      // remember it for this model so the next ask does not pay twice.
      if (result.toolsDropped === true) {
        this.rememberToolsRefused(config);
        if (errand !== null) {
          throw new AskRefused(this.sentence(ERRAND_KEYS.noTools));
        }
        result = await callOnce(false);
      }
    } catch (err) {
      await read.settled();
      if (isAbort(err)) {
        memory?.stopped();
      }
      // A report is whole and stays, however the turn ended. What the tools did stays too, a change in a note as well, so
      // the turn that says it stays with it. A question from a comment has no chat to go on in: there the error is the answer.
      const reported = (reports?.entries().length ?? 0) > 0;
      // ADR-0227: what the agents found is kept with the reason, so *Continue* has it.
      const partial = action === 'ask' && !isAbort(err) ? (partialOf(err) ?? (back === undefined ? null : {})) : null;
      // What was kept meanwhile stays kept, so the row with its Undo has to stay too.
      if (partial === null && !reported && (memory?.entries().length ?? 0) === 0) {
        await dropAsked();
        await writeManifest(new Date(), [], undefined);
        throw err;
      }
      if (reported) {
        this.ports.log?.(`chat ${chatPath}: the answer ended after its report: ${err instanceof Error ? err.message : String(err)}`, 'warn');
        result = { ...partial, text: REPORT_READY };
      } else {
        brokeOff = (err instanceof Error ? err.message : String(err)).slice(0, ERROR_MAX);
        result = { ...partial, text: BROKE_OFF };
      }
    }
    const durationMs = Date.now() - startedAt;
    await read.settled();

    // A tool loop can end without the model ever speaking, even after the
    // loop asked once more for an answer. Where tools ran, the turn
    // is kept with what they did (a write may already be on disk — the
    // trace must not vanish with it) under a line that says so. Only a
    // reply with nothing at all fails like any other generation.
    if (result.text.trim() === '' && (reports?.entries().length ?? 0) > 0) {
      result = { ...result, text: REPORT_READY };
    }
    if (result.text.trim() === '' && ((result.toolTrace?.length ?? 0) > 0 || back !== undefined)) {
      result = { ...result, text: NO_ANSWER_AFTER_TOOLS };
    }
    if (result.text.trim() === '') {
      await dropAsked();
      await writeManifest(new Date(), calledToolsOf(result.toolTrace), result.usage);
      throw new Error('The model returned no message content.');
    }

    // req-677, D-155: a turn that called crew_request answers with its sentence and nothing else (the loop
    // ends on it; this holds it for a provider that ran the call without the loop's final-tool rule).
    const crewCalled = crewSentence !== undefined && calledToolsOf(result.toolTrace).includes(CREW_REQUEST_TOOL_NAME);
    if (crewCalled) {
      result = { ...result, text: crewSentence ?? result.text };
    }
    const modelCalledTasks = (result.toolTrace ?? []).some(
      (message) =>
        message.role === 'assistant' &&
        message.tool_calls?.some((call) => call.function.name === TASKS_LIST_TOOL_NAME),
    );

    // 5 · The reply: an answer to display — the changes the
    // model made with the tools are applied by then — or, from a call
    // without tools, an edit to confirm.
    let outcome: AssistantOutcome;
    if (action === 'review' || errand !== null) {
      // ADR-0176: an errand writes at its place or not at all; a document in the answer is no proposal.
      // req-698, req-829: a review pass leaves suggestions and comments; its words are the overview of its findings, never a proposal.
      outcome = { kind: 'answer', text: proseOutsideFences(result.text) || result.text.trim() };
    } else if (noteChanges().length > 0 || isDrawing) {
      // The note was changed through the tools: whatever the reply fences
      // is no proposal against a text that is already gone. Nor against a drawing, whose text no model writes (ADR-0184).
      outcome = { kind: 'answer', text: proseOutsideFences(result.text) || result.text.trim() };
    } else {
      // A change arrives as a `document` fence; a question (and
      // any reply without a usable fence — a prose decline, a truncated
      // document) degrades to a plain answer instead of a raw-JSON card.
      // A reply the output limit cut holds no whole document: applied, it would drop the rest of the note.
      const fence = result.truncated === true ? null : extractDocumentFence(result.text);
      const after = fence !== null ? normalizeDoc(fence.document) : null;
      // The edit guard (57d): a fence is only a change proposal when it
      // actually changes the document AND the turn was not a task lookup —
      // a model that answers "yes, do that" by wrapping the looked-up list
      // (or the untouched note) in a document fence asked a question, it
      // did not order an edit. The prose around the fence is the answer.
      if (
        request.note !== null &&
        after !== null &&
        after !== normalizeDoc(request.note.body) &&
        !modelCalledTasks
      ) {
        const body = request.note.body;
        outcome = {
          kind: 'edit',
          before: body,
          after,
          previewStyle: pickPreviewStyle(body, after),
          summary: request.question.trim(),
        };
      } else if (request.note !== null && after !== null) {
        outcome = {
          kind: 'answer',
          text:
            proseOutsideFences(result.text) ||
            (modelCalledTasks ? 'Here are the tasks.' : 'No changes were needed.'),
        };
      } else {
        outcome = { kind: 'answer', text: result.text.trim() };
      }
    }
    // ADR-0141 rule 3: what Drey would write into the note's comments itself is asked first, as the tools ask.
    const words = await confirmWords(
      this.ports,
      { note: request.note, action, tools: canCall && result.toolsDropped !== true && !this.toolsRefused(config), bound: boundNow(), foreign: foreign.sources(), access: turnAccess, activeVaultId, prose: proseOutsideFences(result.text), ...(stop === undefined ? {} : { signal: stop }) },
      outcome,
    ).catch(async (error: unknown) => {
      await dropAsked();
      await writeManifest(new Date(), calledToolsOf(result.toolTrace), result.usage);
      throw error;
    });
    outcome = words.outcome;
    // What the user reads — the task matching below anchors to it, never
    // to a rejected fence's document text.
    const answerText = outcome.kind === 'edit' ? result.text : outcome.text;

    // 5b · The post-hoc task block (57b/57c): when the answer talks about
    // tasks — matched against the live index by word overlap, no question
    // keywords, no model discretion — the engine attaches a synthetic
    // `tasks_list` pair carrying the MATCHED subset (importance order).
    // The block is therefore scoped to what the answer discusses: a
    // "tasks of Robert" question yields Robert's tasks even when the
    // model never called the tool. A model call is refined the same way
    // (see refineTasksEntries): an unfiltered call's result is trimmed to
    // the answer's subset. Best-effort overall: an index failure never
    // fails the ask.
    const posthocEntries: ChatToolEntry[] = [];
    let toolEntries = withoutTabTexts(callVaults.kept(abilities?.kept(toolEntriesFromTrace(result.toolTrace)) ?? toolEntriesFromTrace(result.toolTrace)));
    if (tasksTool !== null && answerText.trim() !== '') {
      toolEntries = refineTasksEntries(toolEntries, answerText);
      if (!modelCalledTasks) {
        try {
          // Open tasks first; an answer about finished work (57d) falls
          // back to the completed ones, newest first — never a mixed list.
          const open = await tasksTool.query({ includeDone: false, sort: 'importance' });
          let matched = matchTasksInAnswer(answerText, open);
          if (matched.length === 0) {
            const done = await tasksTool.query({ status: 'done', sort: 'completed' });
            matched = matchTasksInAnswer(answerText, done);
          }
          if (matched.length > 0) {
            const id = `tasks-posthoc-${startedAt}`;
            posthocEntries.push(
              {
                kind: 'call',
                id,
                name: TASKS_LIST_TOOL_NAME,
                arguments: '{"posthoc":true}',
              },
              {
                kind: 'result',
                id,
                content: matched.map((task) => JSON.stringify(task)).join('\n'),
              },
            );
          }
        } catch {
          // Best-effort: the answer stands without the block.
        }
      }
    }

    // 6 · The assistant turn: text, meta, and the tool trace as drey-tool
    // entries — this is what makes the NEXT turn able to replay the loop.
    // The reply's stamp is also its turn manifest's (req-581): the record in the answer's Details
    // finds the manifest by it.
    const endedAt = new Date();
    const assistantTurn: ChatNoteTurn = {
      role: 'assistant',
      at: formatDateTime(endedAt),
      meta: {
        ...(config.llm.model ? { model: config.llm.modelName ?? config.llm.model } : {}),
        ...(config.profile === undefined || this.isDefault(config.profile) ? {} : { profile: config.profile.name }),
        durationMs,
        ...clock.spans(),
        // A provider with its own sessions (the Claude Code CLI) reports the counters of its own
        // inner loop, per message and without its cache: not a turn's cost, so none is shown.
        ...(!caps.sessions && turnUsageOf(result.usage) !== undefined
          ? { usage: turnUsageOf(result.usage) }
          : {}),
        ...(result.truncated === true ? { truncated: true as const } : {}),
        ...(result.contextFull === true ? { contextFull: true as const } : {}),
        ...(buildStarted !== undefined ? { build: buildStarted } : {}),
        ...(viewProposed !== undefined ? { view: viewProposed } : {}),
        ...questions.meta(),
        ...(needsWeb && webMissing() ? { needsWeb: true as const } : {}),
        ...skills.meta(),
        ...(result.toolBudgetExhausted === true ? { roundsUsedUp: true as const } : {}),
        ...(brokeOff === undefined ? {} : { brokeOff }),
        ...(back === undefined ? {} : { back: back.order }),
      },
      text:
        outcome.kind === 'answer'
          ? outcome.text
          : request.note !== null
            ? `${EDIT_PROPOSAL_MARKER} \`${request.note.path}\`]`
            : '',
      // The model's own reasoning of this turn (req-371): display-only,
      // never replayed — the replay builds its messages from `text` and
      // the tool entries alone.
      ...(result.reasoning !== undefined && result.reasoning !== ''
        ? { thinking: result.reasoning }
        : {}),
      attachments: [],
      tool: [
        ...reportsKept,
        ...(reports?.withoutTexts(toolEntries) ?? toolEntries),
        ...(reports?.entries() ?? []),
        ...(abilities?.cards() ?? []),
        ...(memory?.entries() ?? []),
        ...changed.written(attachedAt),
        ...posthocEntries,
      ],
      context: [],
      contextStatus: null,
      start: 0,
    };
    const inTabs = pages.meta(assistantTurn.tool);
    if (inTabs.length > 0) {
      assistantTurn.meta.pages = inTabs;
    }
    // The conversation binding's record (the key of milestone 896, so older conversations stay bound): this turn read
    // a *Private* folder.
    if (read.private) {
      assistantTurn.meta.localOnly = true;
    }
    // The session this answer belongs to, or none: one from before it does not hold this turn.
    const answered = away ? null : (result.sessionRef ?? (resumed ? session : null));
    await this.store.append(chatPath, assistantTurn, {
      ...(config.llm.model ? { model: config.llm.modelName ?? config.llm.model } : {}),
      provider: config.llm.provider,
      session: answered,
    });
    if (answered !== null) {
      this.sessions.recordSession(chatPath, answered, { resumed, refused: held.refused });
    }
    // 6b · What the next turn needs of this one (req-349): the message as it was sent, but for the document's text
    // (req-674), which a past turn names in one line: one call carries the document once, in its newest message.
    if (back === undefined) {
      this.sessions.record(chatPath, userTurnIndex, {
        message: buildAskUserMessage(sent, { at: userTurn.at, changes, documentInline: false, naming, skills: skillsBlock(picked) }),
        naming: naming.files.some((name) => name !== null),
      });
    }
    // The document's text reached the model: it rode the message, it was read, or the model's own changes made it.
    const documentSeen = !naming.document || noteChanges().length > 0 || (note !== null && readInTrace(result.toolTrace, note));
    // D-314: the turn is in the chat note. What follows each runs, and what fails is said beside the answer — never
    // the turn's error, which would give the words back while the note has them.
    const lastChange = noteChanges().at(-1);
    const failedAfter = await afterWrite(
      [
        ['manifest', () => writeManifest(endedAt, calledToolsOf(result.toolTrace), result.usage)],
        // A turn whose tools changed the note persists the document as it stands afterwards as the turn's `edit`
        // entry (applied: true) — the next replay then shows the model its own result, as a confirmed proposal. A change
        // kept as a step or a record needs none: the calls say what it did, and the text before is with it.
        ['edit-outcome', () => (note !== null && lastChange !== undefined && lastChange.step === undefined && lastChange.record === undefined ? this.store.appendEditOutcome(chatPath, { path: note.path, applied: true, after: lastChange.after }) : undefined)],
        // req-674: what this turn saw of the document — the text sent, or what her own direct writes made
        // of it (a proposal waits and is not in the text).
        ['seen-document', () => (note !== null && seenVaultId !== null && documentSeen ? this.ports.seenDocuments?.write(seenVaultId, chatPath, { path: note.path, text: lastChange?.after ?? note.body, turns: userTurnIndex + 2 }) : undefined)],
      ],
      (message) => this.ports.log?.(`chat ${chatPath}: ${message}`, 'warn'),
    );

    // 7 · A brand-new chat gets its TITLE from the model (57e) — the first
    // question was only the placeholder. Fire-and-forget: the ask result
    // returns immediately, the announced title write lands a moment later
    // and the picker/head label pick it up through the change round. Any
    // failure keeps the question-derived title.
    if (created && brokeOff === undefined && this.ports.titles !== undefined) {
      const answerText = outcome.kind === 'answer' ? outcome.text : '';
      void this.ports.titles.afterFirstExchange({ store: this.store, id: chatPath, placeholder: view.meta.title, question: request.question, answer: answerText, readPrivate: boundNow() });
    }

    return {
      chatPath,
      outcome,
      ...(images.refused.length + unread.length > 0 ? { refused: [...images.refused, ...unread] } : {}),
      ...(failedAfter !== undefined ? { afterWrite: failedAfter } : {}),
      ...(words.held ? { held: true as const } : {}),
    };
  }

  /** The lines of the skills in use; a list that cannot be read leaves the message without them, never unanswered. */
  private async skillLines(mayReadPrivate: boolean): Promise<readonly string[]> {
    return (await this.ports.skills?.offered({ mayReadPrivate }).catch((error: unknown) => {
      this.ports.log?.(`the skills were not read: ${String(error)}`, 'warn');
      return [];
    })) ?? [];
  }

  /** Null: the build may start; else the refusal the model reads. */
  private async refusedBuild(asked: BuildRequest, foreign: readonly string[], signal: AbortSignal | undefined): Promise<string | null> {
    if (foreign.length === 0) {
      return null;
    }
    const args = asked.kind === 'order' ? { order: asked.text } : { note: asked.path };
    return this.ports.confirmCall?.({ tool: BUILD_TOOL_NAME, args, foreign, ...(signal === undefined ? {} : { signal }) }) ?? nobodyToAsk(foreign);
  }

  /** What a chat read so far, for a text of it that becomes a note: its reader, *Private* folders, text from others. */
  async readsOf(chat: string, view: ChatNoteView): Promise<FilingReads> {
    const foreign = await this.foreignReads.turn(chat, view.frontmatter.readForeign ?? []);
    return { mayReadPrivate: this.chatReadsPrivate(view.frontmatter), private: isBound(view) || this.privateReads.holds(chat), foreign: foreign.sources() };
  }

  /** False while nobody can answer the chat. */
  private chatReadsPrivate(frontmatter: ChatNoteFrontmatter): boolean {
    try {
      return readsPrivate(this.getConfig(keptProfile(frontmatter)).llm);
    } catch {
      return false;
    }
  }

  /** Records with the chat what a call read that ran on his click; rejects where its note cannot say it. */
  async noteReads(chat: string, reads: { readonly private: boolean; readonly foreign: readonly string[] }): Promise<void> {
    if (reads.private && !(await this.privateReads.record(chat))) {
      throw new AskRefused(this.sentence(UNRECORDED_KEY));
    }
    await (await this.foreignReads.turn(chat, [])).note(reads.foreign);
  }

  /** The lines of the abilities for a message and what they say of its things, once what they hold is recorded with the chat. A failure leaves them out, never the message. */
  private async standing(things: readonly ThingRef[], request: Omit<AbilityRequest, 'workspaceId'>, reads: { readonly notePrivate: () => Promise<void>; readonly noteForeign: (sources: readonly string[]) => Promise<void> }): Promise<string> {
    try {
      const [states, told] = await Promise.all([this.ports.abilityStates?.(request) ?? [], this.ports.thingsTold?.(things, request) ?? []]);
      const all = [...states, ...told.map(({ said }) => said)];
      if (all.some((state) => state.private)) {
        await reads.notePrivate();
      }
      await reads.noteForeign(all.flatMap((state) => state.foreign));
      return `${statesBlock(states)}${thingsBlock(told)}`;
    } catch (error) {
      if (request.signal.aborted) {
        throw error;
      }
      this.ports.log?.(`how things stand with the abilities was not read: ${String(error)}`, 'warn');
      return '';
    }
  }

  /** A first question that failed leaves no chat behind, unless somebody wrote into its note meanwhile. */
  private async discardNew(chatPath: string): Promise<boolean> {
    const gone = await this.store.discardNew(chatPath).catch((error: unknown) => {
      this.ports.log?.(`chat ${chatPath}: the new chat was not removed: ${error instanceof Error ? error.message : String(error)}`, 'warn');
      return false;
    });
    if (gone) {
      this.privateReads.forget(chatPath);
      this.foreignReads.forget(chatPath);
      this.sessions.forget(chatPath);
    }
    return gone;
  }

  /** The chat, or the folder of chats, at `deleted` is gone: nothing of it is sent again, and another chat under its path starts free. A Private read its note does not say yet stays, should it come back. */
  forget(deleted: string): void {
    this.sessions.forget(deleted);
    this.foreignReads.forget(deleted);
  }

  /** The chat, or the folder of chats, was renamed or moved: its next turn is built from its note, and what binds it goes along. */
  follow(from: string, to: string): void {
    this.sessions.forget(from);
    this.sessions.forget(to);
    this.privateReads.follow(from, to);
    this.foreignReads.follow(from, to);
  }

  /** The errand of a turn, looked up again in the note as it was sent; refused before anything is written or sent. */
  private async errandOf(request: AskRequest, turn: { readonly names: readonly string[]; readonly config: MainAppSettings; readonly readable: boolean; readonly foreign: () => Promise<boolean> }): Promise<FoundErrand> {
    const { names, config, readable, foreign } = turn;
    const target = request.note?.vaultId !== undefined && isToolTarget(request.note, await this.ports.listVaults());
    const canWrite = readable && this.capabilities().tools && !this.toolsRefused(config);
    const started = await startErrand({ request, names, canWrite, target, foreign });
    if (typeof started === 'string') {
      throw new AskRefused(this.sentence(started));
    }
    return started;
  }

  /** The catalog's sentence of a refused turn. */
  private sentence(key: AskRefusalKey): string {
    return this.ports.sentence?.(key) ?? key;
  }

  /**
   * req-844: what a concept turn (the architect's) and a review pass (the reviewer's) take of the companion: the owner's
   * own instructions, which hold for every role that writes for him. Its identity, memory, voice and tools stay out.
   */
  private async instructionsRide(): Promise<CompanionRide> {
    // Only this layer is taken, so nothing else that was read binds the conversation.
    const layers = await this.ports.companion?.()?.layers({}).catch((error: unknown) => {
      this.ports.log?.(`the owner's instructions not read: ${error instanceof Error ? error.message : String(error)}`, 'warn');
      return null;
    });
    return { layers: [], instructions: (layers ?? []).filter((layer) => layer.id === OWNER_LAYER), tools: [], call: null };
  }

  /**
   * ADR-0166: what earlier work learned, for the architect of a concept or its reviewer; null on every other turn, and
   * where no plugin has any. Read once per turn: what the chat note records is what every call of it sends.
   */
  private async lessonsFor({ note, review }: AskRequest): Promise<GivenLessons | null> {
    if (note === null || !isConceptNote(note.body)) {
      return null;
    }
    const reader = review !== undefined && review.trim() !== '' ? 'reviewer' : 'architect';
    const lessons = await this.ports.companion?.()?.lessons?.(reader).catch((error: unknown) => {
      this.ports.log?.(`what earlier work learned was not read: ${error instanceof Error ? error.message : String(error)}`, 'warn');
      return [];
    });
    return lessonsBlock(lessons ?? []);
  }

  /**
   * req-581: what the companion brings to a turn. No provider, or one that offers no companion
   * (Crew before its setup): the seed identity. A provider that rejects (it is read never to) leaves
   * the companion out and says nothing.
   */
  private async companionOf(readPrivate: () => Promise<void>): Promise<CompanionRide> {
    const provider = this.ports.companion?.() ?? null;
    if (provider === null) {
      return seedRide(this.ports.assistantName?.() ?? '');
    }
    // H2 (ADR-0141): a journal note of a *Private* folder it lets through binds the conversation.
    const view = { readPrivate };
    const layers = await provider.layers(view).catch((error: unknown) => {
      this.ports.log?.(`companion layers not read: ${error instanceof Error ? error.message : String(error)}`, 'warn');
      return [];
    });
    // Null: the plugin is active without a companion to offer — the seed stands in.
    if (layers === null) {
      return seedRide(this.ports.assistantName?.() ?? '');
    }
    return {
      layers,
      tools: provider.tools,
      // Its plugin may have been switched off, or taken from the profile, while the answer is written.
      call: (name, argsJson) => (this.ports.companion?.() == null ? Promise.resolve(`Error: ${name} is not there any more. Go on without it.`) : provider.call(name, toolArgsOf(argsJson), view)),
    };
  }

  /**
   * req-581: the turn's manifest, beside its chat note's record. Written for every turn whose
   * prompt was built — answered, failed or cancelled — as the engine writes its mission turns'.
   */
  private async writeManifest(
    vaultId: string | null,
    chatPath: string,
    config: MainAppSettings,
    built: { readonly assembly: AssemblyManifest; readonly offered: readonly string[] } | undefined,
    started: Date,
    ended: Date,
    called: readonly string[],
    usage: LlmUsage | undefined,
  ): Promise<void> {
    if (built === undefined || this.ports.manifests === undefined || vaultId === null) {
      return;
    }
    await this.ports.manifests.append(
      vaultId,
      chatPath,
      manifestFor({
        at: ended,
        turnAt: started,
        conversation: chatPath,
        provider: config.llm.provider,
        model: config.llm.modelName ?? config.llm.model ?? '',
        local: config.llm.local === true || isLocalEndpoint(config.llm.provider, config.llm.baseUrl, config.llm.model),
        contextWindow: this.windowOf(config),
        assembly: built.assembly,
        tools: { offered: built.offered, called },
        usage: manifestUsageOf(usage),
      }),
    );
  }
}

/**
 * req-746: seeds `seen` with what Pia has seen in this conversation — the attached note and files, the sections an
 * older turn was given (the removed Vault chip's), every tool call's arguments and every result of the turns before.
 */
function seenInConversation(seen: SeenFiles, turns: readonly ChatNoteTurn[], request: AskRequest): void {
  const texts: string[] = [
    ...(request.note !== null ? [request.note.path] : []),
    ...request.extraFiles.map((file) => file.path),
  ];
  for (const turn of turns) {
    texts.push(...turn.attachments.filter((a) => a.kind === 'note').map((a) => a.path), ...turn.context.map((entry) => entry.path));
    for (const entry of turn.tool) {
      if (entry.kind === 'call') {
        texts.push(typeof entry.arguments === 'string' ? entry.arguments : JSON.stringify(entry.arguments ?? {}));
      } else if (entry.kind === 'result') {
        texts.push(entry.content);
      }
    }
  }
  for (const text of texts) {
    seen.add(text);
  }
}

/** The turn's vaults that the registry lists, in its order (ids of removed vaults drop out). */
function targetsOf(vaults: readonly { readonly id: string }[], vaultIds: readonly string[]): string[] {
  const wanted = new Set(vaultIds);
  return vaults.filter((vault) => wanted.has(vault.id)).map((vault) => vault.id);
}
