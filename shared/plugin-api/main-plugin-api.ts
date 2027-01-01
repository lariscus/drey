/**
 * The main-process plugin context: what a plugin's `main` entry receives
 * from `activate(ctx)`.
 *
 * Constraints on this file:
 * - it runs in the Electron main process, so `electron` types are fine
 *   (`import type` only — the import erases, nothing is required);
 * - it must stay free of DOM types (electron/tsconfig.json compiles all of
 *   `shared/` with `lib: ["ES2022"]`, no DOM — the DOM-typed renderer API
 *   lives in `plugin-api.ts` and is excluded from that compile);
 * - no Angular types (main has none, and plugins are framework-agnostic).
 */
import type { InstalledPlugin, PluginInstallAnswer } from './plugin-install';
import type { SpendReport } from '../budget';
import type { ErrandPlace } from '../errands';
/* eslint-disable drey/module-barrel -- the SDK names types only; through the barrel they would lead to Drey's inside (scripts/packages/guards.mjs) */
import type { AdmittedAttachments } from '../conversation/attachments';
import type { ChatNoteStore } from '../conversation/chat-note-store';
import type { ConversationPrivacy } from '../conversation/conversation-privacy';
import type { ConversationTitles } from '../conversation/conversation-title';
import type { ResponderImpl, TurnRequest, TurnResult, TurnSink } from '../conversation/responder';
/* eslint-enable drey/module-barrel */
import type { BrowserWindow, Certificate, WebContents } from 'electron';
import type {
  ChatAttachment,
  ChatMessage,
  EffortLevel,
  LlmCapabilities,
  LlmChatResult,
  ToolCallEvent,
  ToolSpec,
} from '../llm';
import type { CommentDocumentSource } from '../comment-documents';
import type { AbilityConversation, PluginAbilities } from './ability-chat';
import type { PluginOwnerChats } from './owner-chats';
import type { MainAppSettings } from './app-settings';
import type { TurnProfileRequest } from './profiles';
import type { OpenTabChange, OpenTabOutcome } from '../change-in-tab';
import type { CompanionLayersProvider } from './companion';
import type { CommandRunner } from './command-runner';
import type { ConversationToolProvider } from './conversation-tools';
import type { DrawingsApi } from './drawings';
import type { GuideCall, GuideEntry, PluginGuide } from './guides';
import type { NoteFilingApi } from './note-filing';
import type { PluginMemory } from './memory';
import type { PluginModels } from './models';
import type { PluginSkills } from './skills';
import type { AskOptions, PickFileOptions } from './dialogs';
import type { PluginFiles } from './files';
import type {
  SectionSearchPage,
  SectionSearchPageRequest,
  TagEntry,
  TagPrefixStyle,
  TagRoleStyle,
  TagSearchHit,
  TagSearchQuery,
} from './search-types';
import type { VaultFileEntry, VaultRegistration, VaultStatus } from './vault-types';
import type { PluginManifest } from './manifest';
import type { I18n, StandingNames } from '../i18n';
import type { PluginServiceApi } from './plugin-service';
import type { NotesAccess, NotesFolderReader, NotesFolders } from './service-part';
import type { AskForPicture } from './web-pictures';
import type { MainWebTabsApi, WebTabChat } from './web-tabs';
import type { NoteHistoryPlace, PrepareWorkspace, RegisteredWorkspace } from './workspace-types';

/**
 * What a plugin gets as `api.i18n` (renderer) and `ctx.i18n` (main) since
 * SDK 1.46 (ADR-0091): the host's `t(key, params)` over the shared
 * catalog and its `Intl` helpers. The same shape in both halves; a plugin
 * may `import type { MessageKey } from '../../shared/i18n'` to type the
 * keys it uses, never the module's runtime.
 */
export interface PluginI18nApi extends I18n {
  /**
   * SDK 1.118 (req-724): sets the names every message may use without the call passing them:
   * `{pia}`, the name of the companion this plugin brings. It holds while the plugin runs; when it ends, and with a
   * blank value, the name is the shipped one again, "Assistant". New chat notes and comments are signed with the name
   * in force. Set it in `activate`, before the first `await`: panel titles are read once the plugins have started.
   */
  setNames(names: StandingNames): void;
}

/** Fired after a note save has been written to disk (ADR-0044 rule 4). */
export interface NoteSavedEvent {
  /** The saved note's vault id (ADR-0051). */
  readonly vaultId: string;
  /** Vault-relative path. */
  readonly path: string;
  /** The content as written (frontmatter already bumped), LF. */
  readonly content: string;
  readonly modifiedMs: number;
  readonly eol: '\n' | '\r\n';
  /**
   * True when this save is itself applying a confirmed rewrite
   * (`runOnSaveActions: false` semantics) — hooks must not react to it, or
   * an applied rewrite re-triggers the hook that proposed it.
   */
  readonly applyingAction: boolean;
}

/**
 * What a save hook may return. `content` replaces the note's final content
 * (the hook rewrites, the pipeline adopts — mirroring how the renderer
 * adopts `NoteSaveResult.content` today); `modifiedMs` is the hook's own
 * write time for that rewrite (the pipeline hands it to the renderer as the
 * save result).
 */
export interface SaveHookResult {
  content?: string;
  modifiedMs?: number;
}

export type SaveHook = (
  event: NoteSavedEvent,
) => Promise<SaveHookResult | void> | SaveHookResult | void;

/**
 * A plugin's claim on documents in a vault (SDK 1.44, E14-4c): the files
 * live in a store the plugin writes through its own engine (the tickets
 * plugin's dricket checkout). The base then (1) hands the editor's save of
 * such a document to the route instead of writing the file, and (2) refuses
 * every other route that would write, create, move or delete one
 * ("read-only guard"). Reading and opening stay ordinary.
 */
export interface DocumentRoute {
  /** Whether the route owns this document or folder. Synchronous: the guard asks on every mutation. */
  owns(vaultId: string, path: string): boolean;
  /**
   * The editor's save of an owned document. `body` is the tab's text (LF lines);
   * `force` means the save-conflict merge was resolved against `conflict.content`.
   * Throw to refuse with a message the user sees.
   */
  save(request: { vaultId: string; path: string; body: string; force: boolean }): Promise<DocumentRouteSaveResult>;
  /**
   * SDK 1.48: what a document is called on screen (its tab, the Assistant's chip) when
   * its file name says too little; asked on every read, since 1.51 of every document,
   * owned or not, so a plugin can name files it does not route. Null keeps the file name.
   */
  title?(vaultId: string, path: string, content: string): string | null;
  /**
   * SDK 1.121 (req-725): the same claim on files OUTSIDE every vault, by absolute path —
   * the tickets plugin's dricket checkout that is no vault. An owned file opens in an
   * editor tab (`documents.openFile`), its save goes to `saveFile`, and the base writes
   * it by no other route. Synchronous, like `owns`.
   */
  ownsFile?(absolutePath: string): boolean;
  /** SDK 1.121: the editor's save of an owned out-of-vault file; same contract as `save`. */
  saveFile?(request: { path: string; body: string; force: boolean }): Promise<DocumentRouteSaveResult>;
  /** SDK 1.121: what an out-of-vault file is called on screen; null keeps the file name. */
  fileTitle?(absolutePath: string, content: string): string | null;
  /**
   * SDK 1.179 (req-999): an owned out-of-vault file is shown read-only -- no typing in any mode.
   * Such a file is read whatever its extension, as text (UTF-8 without a NUL byte, or UTF-16 with its byte order
   * mark) up to 5 MB, never when the read deny list names it or its real path (`electron/claimed-read.ts`); an owned
   * file without the mark keeps the extensions of an OS launch. Main refuses its save itself; `saveFile` is not
   * asked. No chat chip follows its tab. A throw marks nothing.
   */
  readOnlyFile?(absolutePath: string): boolean;
  /**
   * SDK 1.179: the real folder a read-only claim is held to, or null. The base judges the read deny list by the
   * file's path relative to it (a checkout under a folder named like a denied one stays readable); without a root
   * it judges the absolute path. A throw counts as null.
   */
  readOnlyRoot?(absolutePath: string): string | null;
  /**
   * SDK 1.222: a document or folder that no tool changes, moves or deletes: the vault tools of the Assistant and of
   * programs on the MCP server, and a plugin's `insideOnly` writes. The route need not own it: the owner's saves,
   * renames and deletes stay as they are, and so do reading and searching. Asked for the path as named and for the
   * place it lands on, links followed; `absolutePath` is the path on disk as the vault names it, not resolved. Answer
   * true for a folder too when moving or deleting it would take a closed file along, or when moving another one there
   * would make one. Synchronous. A throw closes.
   */
  closedToTools?(vaultId: string, path: string, absolutePath: string): boolean;
}

/** What the route reports: the document as stored now, or the stored version that was in the way. */
export type DocumentRouteSaveResult =
  | { content: string; modifiedMs: number }
  | { conflict: { content: string; modifiedMs: number } };

/**
 * Scope for a section search (ADR-0051). Omitted = the active vault (the
 * pre-multi-vault behavior); `{ kind: 'vault' }` = exactly one registered
 * vault; `{ kind: 'vaults' }` = exactly these (SDK 1.223: the project with
 * the notes folder beside it); `{ kind: 'all' }` = every registered vault,
 * hits stamped with their `vaultId`.
 */
export type SectionSearchScope =
  | { readonly kind: 'vault'; readonly vaultId: string }
  | { readonly kind: 'vaults'; readonly vaultIds: readonly string[] }
  | { readonly kind: 'all' };

/**
 * What a plugin registers so base surfaces (MCP `vault_search`) can query sections.
 * SDK 1.203: without `termMatches` and `sectionText`, which nothing called.
 */
export interface SectionSearchProvider {
  /** Tags AND + free-text AND over heading-tagged sections, optionally scoped. */
  search(query: TagSearchQuery, scope?: SectionSearchScope): Promise<readonly TagSearchHit[]>;
  /**
   * Resolves once the first index round of the scope's vaults is through, with
   * the ids of those that could not be indexed. A `search` before that answers
   * from an empty or partial index. Absent = the index is always complete.
   */
  whenIndexed?(scope?: SectionSearchScope): Promise<readonly string[]>;
  /** SDK 1.205: the folders and notes of indexed vaults that could not be read. Absent = none is known. */
  unread?(scope?: SectionSearchScope): Promise<readonly UnreadPlace[]>;
  /**
   * SDK 1.132 (D-163): one page of the hits, ordered by path, vault id, line —
   * snippets only unless `page.withText`. Absent = the host pages `search`.
   */
  searchPage?(query: TagSearchQuery, scope: SectionSearchScope | undefined, page: SectionSearchPageRequest): Promise<SectionSearchPage>;
  /** The tag vocabulary with occurrence counts, aggregated across all vaults. */
  vocabulary(): readonly TagEntry[];
  /** SDK 1.226: the vocabulary of one vault. Absent = the provider tells no vault apart. */
  vocabularyOf?(vaultId: string): readonly TagEntry[];
  /**
   * SDK 1.243: the tags of one vault note by note, as far as it is indexed, notes without a tag left out. It asks no
   * access list, like the vocabulary: who shows a tag to a model judges the notes that carry it (`ctx.vault.judgeRead`).
   */
  tagsByNote?(vaultId: string): ReadonlyMap<string, readonly string[]>;
  /**
   * The tag styles the provider knows about; read only while no plugin gave
   * its own through `ctx.search.registerTagStyles` (SDK 1.226).
   */
  styles?(): TagStyles;
}

/**
 * The configured look of tags: the prefix colors, which base surfaces merge
 * with the auto palette, and the three built-in tag roles (meeting, person,
 * topic) with their prefixes; absent = no roles. Read a tag's role with
 * `resolveTagRole` from `shared/tag-roles`.
 */
export interface TagStyles {
  readonly prefixes: readonly TagPrefixStyle[];
  readonly roles?: readonly TagRoleStyle[];
}

/** A folder or note an index could not read (SDK 1.205); vault-relative, `''` for the vault itself. */
export interface UnreadPlace {
  readonly vaultId: string;
  readonly path: string;
}

export type VaultChangeEventKind = 'refresh' | 'write' | 'delete' | 'rename';

/**
 * One task line, as the base's task surfaces (the assistant's `tasks_list`
 * tool, MCP `tasks_list`) see it — SDK 1.11. A structural twin of the
 * tasks plugin's internal record; the tasks plugin owns the grammar and
 * satisfies this shape.
 */
export interface SdkTaskRecord {
  /** Vault-relative path of the note. */
  readonly path: string;
  /** Owning vault id (ADR-0051). */
  readonly vaultId: string;
  /** 1-based line the task sits on. */
  readonly line: number;
  /** The task text: list marker, checkbox, `#task*` markers and metadata stripped. */
  readonly text: string;
  readonly done: boolean;
  readonly kind: 'checkbox' | 'tag';
  /** Nearest heading above the task, or `null` before the first one. */
  readonly heading: string | null;
  /** Distinct inline `#tags` of the task's heading section, lower-cased. */
  readonly tags: readonly string[];
  /** Due date as written (`YYYY-MM-DD`), else the day of the reminder, or `null`. */
  readonly due: string | null;
  /** When the owner is reminded of it, by the clock of the computer (`YYYY-MM-DD HH:MM`), or `null` (SDK 1.289). */
  readonly remind?: string | null;
  /** The line's priority glyph, or `null` (= normal). */
  readonly priority: 'highest' | 'high' | 'low' | null;
  /**
   * Completion date as written (`YYYY-MM-DD`), or `null` (SDK 1.13).
   * Absent on records persisted before 1.13.
   */
  readonly completed?: string | null;
}

/**
 * The deterministic list orders a `TaskQueryProvider` offers (SDK 1.12;
 * `completed` since 1.13).
 */
export type TaskQuerySort = 'file' | 'due' | 'priority' | 'importance' | 'completed';

/** Which tasks a query returns by done state (SDK 1.13). */
export type TaskQueryStatus = 'open' | 'done' | 'all';

/** Options for `TaskQueryProvider.query`; omitted fields mean "no restriction". */
export interface TaskQueryOptions {
  /** Only this vault's tasks (ADR-0051); omitted = every registered vault. */
  readonly vaultId?: string;
  /** Include completed tasks; default `false` (open tasks only). */
  readonly includeDone?: boolean;
  /**
   * Open tasks, completed tasks, or both (SDK 1.13). Wins over
   * `includeDone` when set; omitted = `includeDone`'s answer.
   */
  readonly status?: TaskQueryStatus;
  /**
   * Only tasks completed on or after this `YYYY-MM-DD` (SDK 1.13). The
   * date is the line's completion date, else the date in the note's file
   * name; a task with neither never matches.
   */
  readonly completedSince?: string;
  /**
   * The list order, applied by the provider (the data owner). `file` =
   * path + line; `due` = due date ascending, undated last; `priority` =
   * highest > high > normal > low; `importance` (the assistant block's
   * default) = due asc → priority → path/line; `completed` = completion
   * date newest first, undated last. Ties always fall back to
   * path + line. Default `file`.
   */
  readonly sort?: TaskQuerySort;
  /** Whitespace-split terms every task's text + heading must contain (AND). */
  readonly text?: string;
  /** One tag the task's section must carry — exact or namespace ancestor. */
  readonly tag?: string;
  /** Only tasks whose due date is before today (overdue). */
  readonly overdue?: boolean;
}

/**
 * What a plugin registers so base surfaces (the assistant's `tasks_list`
 * tool, MCP `tasks_list`) can query — and complete — tasks. SDK 1.11,
 * query filters/order since 1.12. The tasks plugin is the data owner:
 * the grammar (scanner, line resolution, the done toggle) lives there,
 * never in a consumer.
 */
export interface TaskQueryProvider {
  query(opts?: TaskQueryOptions): Promise<readonly SdkTaskRecord[]>;
  /** As `SectionSearchProvider.whenIndexed`, for one vault or (omitted) every vault. */
  whenIndexed?(vaultId?: string): Promise<readonly string[]>;
  /** As `SectionSearchProvider.unread`, for one vault or (omitted) every vault. */
  unread?(vaultId?: string): Promise<readonly UnreadPlace[]>;
  /**
   * Completes (or re-opens) one task line. The recorded `line` may be
   * stale — the provider re-resolves it against the current file content
   * and throws when the task cannot be located unambiguously. Returns the
   * updated record.
   */
  setDone(task: SdkTaskRecord, done: boolean): Promise<SdkTaskRecord>;
}

export interface VaultChangeEvent {
  readonly kind: VaultChangeEventKind;
  /** Vault-relative path, when the kind is specific to one (`write`/`delete`/`rename`). */
  readonly path?: string;
  /**
   * The vault the event concerns (ADR-0051). Absent on `refresh` means ALL
   * registered vaults must rebuild (a registry mutation or a full refresh
   * round); a present vaultId scopes the event to that one vault.
   */
  readonly vaultId?: string;
  /**
   * On a `rename` (SDK 1.208): the vault and the path the file or folder had before. A rename another program made is
   * reported as a `delete` and a `write` instead.
   */
  readonly from?: { readonly vaultId: string; readonly path: string };
  /**
   * On a `refresh`: the owner asked to re-read the vault from disk
   * (SDK 1.137, D-161 review). An index that skips notes whose stamp is
   * unchanged reads every note on this round once -- an outside edit that
   * kept the time and the size is otherwise never seen.
   */
  readonly force?: boolean;
}

/** A note's size and modification time as a sweep listed them (SDK 1.135, D-161). */
export interface NoteStamp {
  readonly mtimeMs: number;
  readonly size: number;
}

/** One note a sweep read for a plugin (SDK 1.135, D-161). */
export interface SweptNote {
  readonly path: string;
  readonly content: string;
  readonly stamp: NoteStamp;
}

/** What a listing of a vault's notes does not hold (SDK 1.205). */
export interface NoteListingGaps {
  /** Folders and notes that are there and could not be read, vault-relative. What was known of them still holds. */
  readonly unread: readonly string[];
  /** Whether anything was left out because git ignores it. */
  readonly ignoresSome: boolean;
  /** Whether git ignores a note, also one saved after the listing: it belongs in no index. */
  isIgnored(path: string): boolean;
}

/** What `ctx.vault.sweepNotes` asks of a plugin (SDK 1.135, D-161). */
export interface NoteSweepRequest {
  readonly vaultId: string;
  /** Whether the plugin needs this note's text; `false` skips the read for it (its copy is current or the path is out of its scope). */
  wants(path: string, stamp: NoteStamp): boolean;
  /** Gets each wanted note's text, in path order. */
  take(note: SweptNote): void;
  /** Called once, before the round resolves (SDK 1.205). */
  gaps?(gaps: NoteListingGaps): void;
}

/** Optional vault targeting for a `ctx.vault` operation; omitted = the active vault. */
export interface VaultOpOptions {
  readonly vaultId?: string;
  /**
   * SDK 1.173 (D-274): a write or delete a model asked for — refused (rejects) when where it really lands, every
   * link followed, lies outside the vault. Ignored by reads. Absent: the path is resolved by its name, as the
   * owner's own saves are.
   */
  readonly insideOnly?: boolean;
}

/** What became of a `ctx.vault.rewrite` (SDK 1.195). */
export type NoteRewriteResult =
  /** The file holds `content` now (LF, as the callback returned it). */
  | { readonly kind: 'written'; readonly content: string }
  /** The callback had nothing to change; nothing was written. */
  | { readonly kind: 'unchanged' }
  /** The file changed under both attempts; nothing was written. */
  | { readonly kind: 'conflict' };

/** {@link VaultOpOptions} for the flat note listing (SDK 1.136, D-161). */
export interface MarkdownListOptions extends VaultOpOptions {
  /**
   * A vault-relative folder: only the notes below it are listed (paths
   * stay vault-relative). A folder that does not exist lists nothing.
   */
  readonly under?: string;
  /** Without what git ignores: the notes the indexes and searches cover (SDK 1.205). */
  readonly searchable?: boolean;
  /** With `searchable`: called once with what the listing does not hold, before it resolves (SDK 1.205). */
  readonly gaps?: (gaps: NoteListingGaps) => void;
}

/** Unsubscribe function handed out by every `on*` registration. */
export type Unsubscribe = () => void;

/** Options for the LLM chat facade. `taskId` enables `llm.cancelTask(taskId)`. */
export interface MainChatOptions {
  readonly temperature?: number;
  readonly taskId?: string;
  /**
   * Incremental text (ADR-0047). A provider that cannot stream delivers
   * the full text through exactly one call, so consumers never branch.
   * In-process only -- the renderer-side facade (`api.llm`) cannot take a
   * callback across the IPC boundary and grows an `onDelta` push instead.
   */
  readonly onDelta?: (delta: string) => void;
  /**
   * Incremental reasoning — the model's own thinking as it streams in
   * (OpenAI-compatible `reasoning_content`, Anthropic thinking deltas;
   * SDK 1.73). Display only: never part of the reply text and never
   * replayed to the model. In-process only, like `onDelta`.
   */
  readonly onReasoning?: (delta: string) => void;
  /**
   * Continue a provider-side session (Claude Code's `--resume`). Only
   * honoured by providers with the `sessions` capability; the result's
   * `sessionRef` is the handle to pass back here.
   */
  readonly sessionRef?: string;
  /**
   * Opts this ONE call into the vault tools (ADR-0021, recut in ADR-0071):
   * the model may list, search and read the vault (`vault_list`,
   * `vault_search`, `vault_read`) and — unless the user's vault write rule
   * (`tools.vault.write`) is `off` — change it (`vault_edit`,
   * `vault_write`, `vault_move`, `vault_delete`; a write is confirmed in
   * the diff dialog or applied directly, per that rule). The app's own
   * folders (`chats/`, `.drafts/`) stay out. The tools stay base — the
   * plugin never gets the `VaultTools` instance itself.
   */
  readonly vaultTools?: boolean;
  /**
   * The vaults this ONE call's vault tools may touch (SDK 1.20; since
   * SDK 1.24 the scope of reading AND writing, enforced where a tool
   * runs, ADR-0071): vault ids — the assistant passes every vault of the
   * workspace in front (SDK 1.185; the Vault chip was removed). A `vault` argument outside it is refused; without the
   * argument a listing or search covers all of them. Absent: every
   * registered vault. Empty: none, whatever the workspace's rights name; the call has its `vaultToolsFiles` alone.
   */
  readonly vaultToolsScope?: readonly string[];
  /**
   * Files this ONE call's vault tools may read and change beside the
   * vaults of `vaultToolsScope` (SDK 1.25, ADR-0071) — the assistant
   * passes the note attached to the question, so the model changes it
   * with `vault_edit` even on a call that reaches no vault (an empty scope
   * then offers `vault_read`, `vault_edit` and `vault_write` for these
   * files only). `vaultId` absent: the active vault; `null`: a tab that
   * belongs to no vault (never saved) — `path` is then the tab's name, and
   * the file is read and changed in the editor only, never saved by a
   * tool. Such a file can always be changed: where the user's write rule is `off`, the change is
   * asked in the diff dialog. `live` (ADR-0049) puts every change into the
   * file's open tab at once — no dialog, not saved.
   */
  readonly vaultToolsFiles?: readonly {
    readonly vaultId?: string | null;
    readonly path: string;
    readonly live?: boolean;
    /**
     * A `live` file's text as the model last saw it (SDK 1.70). A whole-file overwrite of a text
     * the owner changed in the meantime is refused once, so keystrokes typed before the turn's
     * first write are never replaced unseen; the box is updated as the call goes on.
     */
    readonly liveSeen?: { text: string };
    /**
     * The file's text as this call's message carries it (SDK 1.242); absent: the message only names it. The model
     * may then name a passage of it by its first and last words instead of copying it, and may replace it as a whole.
     */
    readonly text?: string;
  }[];
  /**
   * What a change of an existing Markdown note becomes in this ONE call (SDK 1.242, ADR-0174). `write`: the owner asked
   * for it in a conversation, so it is written at once, and Drey keeps the text before until he is done with it; for what the
   * model finds by itself the call then offers `vault_propose`. Absent or `propose`: it waits until he accepts it.
   * A call with `vaultToolsAuthor` always proposes.
   */
  readonly vaultToolsChanges?: 'write' | 'propose';
  /**
   * The run of one errand (SDK 1.245, ADR-0176): the owner pressed a line of a note that calls the Assistant. The call gets
   * `errand_write`, which puts its text at that place at once, also after the web was read, as a step he can undo. Every
   * other change waits for him, a new note is asked, nothing is moved or deleted, and no MCP server is offered.
   */
  readonly vaultToolsErrand?: ErrandPlace;
  /**
   * Vault tools this ONE call leaves out (SDK 1.110, req-675): the caller decides by what the owner
   * did which tools the model gets — the assistant's answer to a reply in a comment thread leaves `vault_comment_add`
   * out — instead of a prompt paragraph asking the model to leave them alone. A name left out is
   * neither offered nor run (ADR-0071).
   */
  readonly vaultToolsExclude?: readonly string[];
  /**
   * The name this ONE call's comment tools sign with (SDK 1.127, req-698): a review pass signs its threads
   * and suggestions with its profile's label. Absent: the name in force (`i18n.setNames`; "Assistant" without a companion). A call that names one
   * is a reviewer's (req-829): a change that would act on another author's open suggestion is refused.
   */
  readonly vaultToolsAuthor?: string;
  /**
   * SDK 1.252 (ADR-0186): the caller takes pictures, so its vault tools include `vault_look`: the model may look at a
   * picture of the vault, under the rules of `vault_read`. Drey first finds out, once per model, whether it sees; to one
   * that does not nothing is sent. The picture rides in the later rounds of this ONE call and in no other call.
   */
  readonly vaultToolsPictures?: true;
  /**
   * The model this one call runs on, at the provider of the Assistant's connection. Absent: the model of that
   * connection. The call reads a workspace's
   * *Private* folders only when the connection's flag `MainAppSettings.llm.mayReadPrivate` is on and this model's id does not
   * end in `-cloud` / `:cloud`.
   */
  readonly model?: string;
  /**
   * Called after a vault tool of this call changed a file (SDK 1.25):
   * the text before and after, `\n` line ends; `vaultId` is `''` for a
   * tab outside every vault. In-process only.
   */
  readonly onVaultChange?: (change: {
    vaultId: string;
    path: string;
    before: string;
    after: string;
    /** SDK 1.242: the step the text before is kept in; absent: it is kept in none. */
    step?: string;
    /** SDK 1.253: of a draw.io drawing: the change record beside it that keeps the version before, in place of a step. */
    record?: string;
    /** SDK 1.253: with `record`: how many parts of the drawing changed. */
    places?: number;
  }) => void;
  /**
   * Opts this ONE call into the EXTERNAL tool set (SDK 1.15, ADR-0063):
   * the built-in `web_fetch` and the tools of the user's MCP servers
   * (`mcp__<serverId>__<tool>`), as far as `tools` config enables them.
   * Each call passes its source's approval rule in the host. Plugin tools
   * and the vault set win a name collision.
   */
  readonly externalTools?: boolean;
  /**
   * SDK 1.246 (ADR-0177): the owner sees the conversation of this call, so a page that `web_fetch` cannot read plainly
   * may open in a tab of the Assistant's, and the model may ask for him there (`web_needs_you`). Absent: no page opens a
   * tab. The model may also list and read the web pages he has open himself (ADR-0183); `typed` answers with the messages he
   * wrote, for only addresses in them are open to it after that. `page` hears what becomes of each; the page of a call is told between the call's `start` and `end`.
   */
  readonly webTabs?: WebTabChat;
  /**
   * SDK 1.258 (ADR-0190): shows the owner a picture of the web before it goes into a note, and answers what he pressed. With
   * `webTabs` and `vaultToolsChanges: 'write'` the call then offers `vault_insert_picture`. Told between the call's `start`
   * and `end`; a true lets Drey write what the question shows, and nothing asks him again.
   */
  readonly askForPicture?: AskForPicture;
  /**
   * SDK 1.182 (milestone 937, M3): asked before each call of an EXTERNAL tool (`web_search`,
   * `web_fetch`, an MCP server's tool) runs; a string is the refusal the model reads in place of the call's result,
   * null lets it run. The Assistant refuses them once its turn drew on a folder on the Private list: private text
   * could ride out in a query, a URL or an argument.
   */
  readonly vetExternalCall?: (name: string, argsJson: string) => string | null;
  /**
   * SDK 1.188 (ADR-0141): called after each call of the vault set or the repository tools that let
   * through something of a folder on the workspace's *Private* list (a read, or a name a listing, a search or the task
   * list showed). The caller records that its conversation read Private; such a conversation stays bound to
   * connections allowed to read Private. SDK 1.204: a promise it returns is waited for before the model gets what was
   * read, so the record stands first; one that rejects keeps the text back, and the model reads the error.
   */
  readonly vaultToolsReadPrivate?: (call: { readonly name: string; readonly argsJson: string }) => unknown;
  /**
   * SDK 1.257: called while a call of the vault set or the repository tools runs, with the id of the one vault it worked
   * in; not for a call over several, whose answer labels each path. `folders`: where the files lie that the answer speaks
   * of without naming them (the subjects of commits). The caller keeps both with the call, so that what the call read is
   * judged there later on.
   */
  readonly vaultToolsWorkedIn?: (vaultId: string, folders?: readonly string[]) => void;
  /**
   * SDK 1.190 (ADR-0141 rule 3, owner 2026-12-21): whether the caller's conversation has read a *Private* folder, asked
   * at each change. While true — or once a call of this request let *Private* through — every change of the vault set
   * that does not land in a *Private* folder is asked, whatever the write rule.
   */
  readonly vaultToolsBound?: () => boolean;
  /**
   * SDK 1.226 (ADR-0152): the sources of text from others the caller's conversation read already, by the names the owner
   * reads: in earlier turns, in what this turn carries, through the caller's own tools. Asked at each change: while there
   * is one, or once a call of this request read some, a change of the vault set is asked whatever the write rule, but for one
   * the owner can take back (ADR-0225).
   */
  readonly vaultToolsForeign?: () => readonly string[];
  /**
   * SDK 1.226 (ADR-0152): called when a call of this request read text from others (a web page, an outside tool, a folder
   * the owner marked), with every source of the request so far. The caller keeps them with its conversation, for the text
   * stays in it. A promise is waited for before the model gets what was read; one that rejects keeps the text back.
   */
  readonly vaultToolsReadForeign?: (sources: readonly string[]) => unknown;
  /**
   * Opts this ONE call into the repository tools (SDK 1.111, req-611): `repo_list`, `repo_grep`,
   * `repo_read`, `git_log`, read-only, over the repositories of the open workspace, under the base's
   * deny list. Offered only while the workspace lists a repository that exists on this device —
   * otherwise the call gets none (`toolSpecs` says which). Plugin tools and the vault set win a name.
   */
  readonly repoTools?: boolean;
  /**
   * The plugin's OWN tool specs for this ONE call (ADR-0049): the model may
   * call them before its final answer, and `onToolCall` runs each one.
   * Merged with the vault tool set when `vaultTools` is also set — on a
   * name collision the plugin's tool wins. Ignored by providers with the
   * `tools: false` capability (the CLI providers).
   */
  readonly tools?: readonly ToolSpec[];
  /**
   * SDK 1.292: tools of the plugin's own that come once the model read a guide in this call, by the guide's id. For what is
   * seldom asked for and long to describe. `onToolCall` runs them. A guide read in an earlier turn is the caller's to
   * know: it then puts them into `tools`.
   */
  readonly guidedTools?: Readonly<Record<string, readonly ToolSpec[]>>;
  /**
   * Runs one plugin tool call; the resolved text goes back to the model as
   * the tool result. The arguments were checked against the tool's
   * `parameters` before this runs (SDK 1.23). Report a failure as text
   * starting with `Error:` and say how to correct the call; a throw is
   * turned into such a text and no longer fails the chat call. The third
   * parameter is the call's cancellation signal (SDK 1.36): a tool that
   * waits on the user races its waits against it and rejects with an
   * `AbortError`-shaped error, which the loop lets through instead of
   * flattening into an `Error:` result. In-process only (same boundary
   * as `onDelta`).
   */
  readonly onToolCall?: (name: string, argsJson: string, signal?: AbortSignal) => Promise<string>;
  /**
   * SDK 1.163 (req-883): the registered tool groups (`ctx.tools.register`) this call takes — their names, or `all` for
   * every registered group a plugin offers to chats. Absent = none. A group whose provider `writes` rides only while
   * `vaultToolsScope` reaches a vault and `tools.vault.write` is `auto` (its calls are not asked). The call's own `tools` and the vault set win a shared name.
   */
  readonly toolGroups?: readonly string[] | 'all';
  /**
   * SDK 1.243 (ADR-0175): the call may read the guides (`ctx.guides`) with `guide_read`. The caller puts their list into
   * its prompt, only while `ctx.llm.toolSpecs` names the tool. They are read for the vaults of `vaultToolsScope`.
   */
  readonly guides?: true;
  /**
   * SDK 1.267 (ADR-0204): the call is a turn of a chat the owner sees, and takes the tools of the abilities plugins
   * registered (`ctx.abilities`), each held to its rule. Absent: none. It needs `vaultToolsBound`, `vaultToolsForeign`
   * and what records them, for the rules go by what the chat read.
   */
  readonly abilities?: AbilityConversation;
  /**
   * SDK 1.276 (ADR-0215): the message came from a page outside Drey (`TurnRequest.remote`). Drey gives the call no tool of
   * the vault but, SDK 1.293, those that read the PDFs of `vaultToolsFiles` that lie with the chats, none of the repositories, the tool groups or his MCP servers, and asks nothing in its window: a call that would
   * have to ask does not run, and the model hears that it works in Drey on the computer. The web search and the reading of
   * pages stay, as `externalTools` says.
   */
  readonly away?: true;
  /**
   * How many rounds of tool calls this call may take. Absent: the user's
   * setting (`tools.maxRounds`, SDK 1.23). When the budget is used up the
   * model is asked once for its answer without tools and the result
   * carries `toolBudgetExhausted`; the same where the next round would
   * outgrow the model's context window, if the user entered it.
   */
  readonly maxToolRounds?: number;
  /**
   * Progress of the tool loop (SDK 1.23, ADR-0071): one `start` before a
   * tool runs and one `end` after it, for every tool of the call — the
   * plugin's own, the vault set and the external ones. In-process only.
   */
  readonly onToolEvent?: (event: ToolCallEvent) => void;
  /**
   * Images embedded into the LAST user message of this one call
   * (`ChatAttachment` is bytes — the caller resolves them; the provider
   * stays vault-ignorant). Ignored unless the active provider declares the
   * `imageAttachments` capability.
   */
  readonly attachments?: readonly ChatAttachment[];
  /**
   * Hard output cap for this one call (a transcription can run long).
   * Sent as `max_tokens` (or `max_completion_tokens`, where a model takes only
   * that); a model's thinking counts against it. A server that takes neither
   * gets none. Providers without such an option (Claude Code) ignore it.
   */
  readonly maxOutputTokens?: number;
  /**
   * Ask the provider to cache this call's prompt prefix (SDK 1.68, req-349): the Anthropic dialect
   * sets `cache_control` breakpoints after the system and tool block, after the history and on the
   * newest tool result of the loop. Off by default — a one-shot call would pay the cache's write
   * premium for nothing. The result's `usage` then carries `cacheReadTokens` and
   * `cacheCreationTokens` where the provider reports them. Providers whose servers cache an
   * identical prefix on their own ignore it.
   */
  readonly promptCache?: boolean;
  /**
   * SDK 1.241: how much the model thinks and writes. Absent: nothing is sent, the model's own default holds. A model
   * that refuses the level is asked once more without it. `capabilities().effort` says when a caller may name one.
   */
  readonly effort?: EffortLevel;
}

/** What the Files-panel context menu was opened on (SDK 1.32). */
export interface FilesContextMenuTarget {
  readonly vaultId: string;
  readonly vaultName: string;
  /** Vault-relative path; `''` is the vault root row. */
  readonly path: string;
  readonly type: 'file' | 'directory';
}

/** One plugin-contributed row in the Files-panel context menu. */
export interface FilesContextMenuItem {
  readonly label: string;
  readonly title?: string;
  /** Grayed out, unclickable. */
  readonly disabled?: boolean;
  run(): void | Promise<void>;
}

/**
 * The turn `ctx.repoTools` answers for (SDK 1.194). The host decides its reader; the plugin names the model the turn
 * runs on and may narrow the reader, never widen it.
 */
export interface RepoToolsTurn {
  /** The turn's model; absent or null = the Assistant's connection's own. */
  readonly model?: string | null;
  /** The turn's own route may not read *Private*: no *Private* repository. */
  readonly withoutPrivate?: true;
  /**
   * A turn through a CLI harness: the route it runs on and the route the owner switched to *May read private folders*
   * (`<model>/<account>/<harness>`, null = none). The host then judges that route's own flag (`routeReadsPrivate`),
   * never the Assistant's connection. Honoured only from the tickets plugin (by the id the host gave it, Pia's turn);
   * every other plugin's `route` is ignored.
   */
  readonly route?: { readonly served: string | null; readonly flagged: string | null };
}

/**
 * SDK 1.246: a site asks a page for a certificate of the owner's. True takes the question over: `send` must be called once
 * then, without a certificate for none.
 */
export type TakeCertificateRequest = (request: {
  readonly page: WebContents;
  /** The host and port that ask. */
  readonly url: string;
  readonly list: readonly Certificate[];
  readonly send: (certificate?: Certificate) => void;
}) => boolean;

/**
 * The context handed to a plugin's main entry. Everything is scoped to the
 * activating plugin: `ipc.handle` registers into that plugin's method
 * allowlist, `config` reads that plugin's own config file, `log` prefixes
 * the plugin id.
 *
 * A registration under an id that is taken is refused and logged; the earlier
 * one stays, and the returned function does nothing.
 */
export interface MainPluginContext {
  readonly pluginId: string;
  readonly manifest: PluginManifest;

  /** SDK 1.284: files outside the vaults: shown in the window, moved into the recycle bin. */
  readonly files: PluginFiles;

  /** SDK 1.264 (ADR-0197): the installed plugins. */
  readonly plugins: {
    /**
     * Has Drey install the package at `zip` (a full path). Drey reads it, asks the user in a dialog of its own, which names
     * the package, its version and the plugin it replaces, and installs exactly what it read. Settings and data of the
     * plugin stay. Several calls are asked one after another. Never rejects for what is wrong with the package.
     */
    install(zip: string, options?: { readonly windowId?: number }): Promise<PluginInstallAnswer>;
    /** The plugin the user installed under this id, null when there is none. One that Drey brings is not among them. */
    installed(id: string): Promise<InstalledPlugin | null>;
    /** Starts Drey again, for a button the user pressed. Drey asks about unsaved notes and running work as with every quit, and stays when the user wants that. */
    restart(): void;
  };

  readonly app: {
    /** The main window is created after plugins activate — subscribe, don't poll. */
    onMainWindowCreated(cb: (win: BrowserWindow) => void): Unsubscribe;
    /** The window itself, for a plugin that draws into it. For a dialog use `pickFile` or `ask`. */
    getMainWindow(): BrowserWindow | null;
    /** The system's file dialog. Answers the chosen paths, none when it is cancelled. */
    pickFile(options: PickFileOptions): Promise<readonly string[]>;
    /** A question in a system dialog. Answers the place of the pressed button in `buttons`. */
    ask(options: AskOptions): Promise<number>;
    /**
     * SDK 1.246: takes over the question of a site for a certificate of the owner's. What is not taken gets none. Only the
     * plugin with the id `browser` may.
     */
    answerClientCertificates(take: TakeCertificateRequest): Unsubscribe;
    /** Drey quits, before any `deactivate`. Nobody waits for what it does behind its first `await`. */
    onWillQuit(cb: () => void): Unsubscribe;
    /**
     * A guard asked when the owner closes the main window (SDK 1.53, req-164),
     * after the save-before-exit prompt answered "save" or "exit without
     * saving": resolve `true` to let the close go on, `false` to cancel it
     * (the window stays). A guard may ask the owner itself (`ask`); guards run one after another, the first `false`
     * wins. A guard that throws lets the close go on.
     *
     * `ends` (SDK 1.238) asks nobody: it answers in a sentence what of the plugin's would end with Drey now, null when
     * nothing would. Drey says it before the owner decides on an installation.
     */
    registerQuitGuard(guard: () => Promise<boolean>, ends?: () => Promise<string | null>): Unsubscribe;
    /**
     * SDK 1.229: the owner clicked a notification that this plugin's part of Drey Service gave (`ServiceNotice`);
     * `open` is the word it gave with it. Subscribe in `activate`: a click that started Drey is told once every
     * plugin has started, and the page of the window may still be loading then. The word came over Drey's command
     * line, where any program can write one: look it up among what you know, and never run or read what it names as a path.
     */
    onOpenRequest(handler: (open: string) => void): Unsubscribe;
    readonly appVersion: string;
    /** The app's user-data root (SDK 1.27): app-data a plugin may build
     *  on, e.g. `<userRoot>/fleet` for the fleet runner's runtime files.
     *  Never vault content. */
    readonly userRoot: string;
  };

  readonly vault: {
    /**
     * The registered vaults with their live status (ADR-0051). In a workspace
     * (ADR-0116, SDK 1.89) the active workspace's folders — main folder,
     * repositories, reference folders — each with its `kind`. Each carries its
     * `chatsDir` (SDK 1.99, req-599): where its chat notes live, the
     * workspace's `chats:` for a main folder, else `chats`.
     */
    listVaults(): Promise<readonly VaultStatus[]>;
    /**
     * Every folder Drey knows (SDK 1.89): in a workspace the folders of every
     * workspace on this device, for work that spans them (the crew's board);
     * before the conversion the same as `listVaults`.
     */
    listAllVaults(): Promise<readonly VaultStatus[]>;
    /**
     * Every workspace this device knows, resolved here (SDK 1.90, ADR-0116):
     * id, name, colour, purpose, `docs`, whether it is active, and its folders
     * with kind, path and vault id — what the tickets plugin hands Drey Service
     * as `workspaces.registered`. Empty before the vaults are converted.
     */
    listWorkspaces(): Promise<readonly RegisteredWorkspace[]>;
    /**
     * This device's *New workspaces in* folder (SDK 1.103, req-526), where a new
     * workspace's main folder is made; null before the first workspace. The
     * tickets plugin makes the crew home beside them (`<folder>\.crew`).
     */
    newWorkspacesIn(): Promise<string | null>;
    /**
     * SDK 1.212: `prepare` runs while *New workspace* makes a workspace, once its main folder is there and before
     * anything says it is a workspace: the place for a file or a rule of the plugin's own in that folder. When it
     * rejects, no workspace is made and the dialog shows the message, so say it in the owner's words. Not asked for
     * a workspace that is opened, nor for one made while the plugin is off. SDK 1.266: `origin.byNewPlugin` says
     * whether *New plugin…* makes it; the folder of any other new workspace may hold files of somebody else.
     */
    onNewWorkspaceFolder(prepare: PrepareWorkspace): Unsubscribe;
    /**
     * The note history's folder and its limits now (SDK 1.178, ADR-0060): what the tickets plugin
     * hands Drey Service, which keeps a version of every text a phone's save replaces there and takes the save lock
     * in its `.locks` folder. Null where this host keeps no history.
     */
    historyPlace(): Promise<NoteHistoryPlace | null>;
    /**
     * req-812 (SDK 1.140): the owner's Confirm on Pia's *Rename note* card — renames or moves the file
     * `from` of the vault `vaultId` to `to` (both vault-relative, `to` the full new path) through the base's
     * `vault_move`, without its approval dialog: links and attachments follow, open tabs re-key, the app's own
     * folders stay refused. Every chat note bound to the old path is bound to the new one. Answers the final
     * path and the tool's line, or the refusal. Call it only on the owner's click.
     */
    moveNote(input: { readonly vaultId: string; readonly from: string; readonly to: string }): Promise<{ readonly ok: true; readonly path: string; readonly text: string } | { readonly ok: false; readonly error: string }>;
    /** Files a text as a note where the owner says (SDK 1.248); absent where this host cannot. */
    readonly filing?: NoteFilingApi;
    read(path: string, opts?: VaultOpOptions): Promise<string>;
    /**
     * Writes a file, and the app sees it immediately: after writing, the same
     * external-change round an MCP write runs fires (per-file plugin index
     * events + one scoped `vault:changed` renderer push) — the Files tree,
     * the tag index and any clean open tab of that path refresh.
     */
    writeAnnounced(path: string, content: string, opts?: VaultOpOptions): Promise<number>;
    /**
     * SDK 1.195: changes a text file from the text it holds. `change` gets the file's text with LF line
     * ends and returns the new text, or null for nothing to change; every line it leaves alone keeps its
     * own line ending. The write carries the state the text was read in: when the file changed meanwhile,
     * `change` runs once more on the fresh text, and a second change in between answers `conflict` with
     * nothing written. Announced like `writeAnnounced`. Rejects, with nothing written, when the file cannot
     * be read or written, is not UTF-8 text, or was moved or deleted before the write.
     * Prefer it over `read` followed by a write, which overwrites whatever came between.
     */
    rewrite(path: string, change: (text: string) => string | null, opts?: VaultOpOptions): Promise<NoteRewriteResult>;
    /**
     * Deletes a vault file or folder over the app's delete path (milestone
     * 52): to the OS recycle bin by default, permanently on volumes
     * without a bin — never silently unrecoverable. Returns whether the
     * target landed in the bin. Announced like `writeAnnounced`, so tree
     * and indexes follow immediately. (SDK 1.14 — the assistant's
     * template_delete is the first consumer.) SDK 1.225: `binOnly`: only to the bin; false then means that nothing
     * took it and it is still there.
     */
    delete(path: string, opts?: VaultOpOptions & { readonly binOnly?: boolean }): Promise<boolean>;
    /**
     * SDK 1.173 (D-274): why a write or delete at `path` that a model asked for would be refused for where it
     * really lands (a link out of the vault, a link that leads nowhere, `..` or `:` in the path), as a sentence
     * for the model; null when it lands inside. Ask it before the owner is shown the change.
     */
    landingRefusal(path: string, opts?: VaultOpOptions): Promise<string | null>;
    /**
     * SDK 1.190 (ADR-0141 rule 3): where a change at `path` really lands, links followed (a new file: its folder's).
     * Rejects when that cannot be told — a file with a second name on disk (a hard link): treat it as outside *Private*.
     */
    landingOf(path: string, opts?: VaultOpOptions): Promise<string>;
    /**
     * SDK 1.189 (ADR-0141): the one read point's verdict on reading the vault file `path` (of `opts.vaultId`, else the
     * active vault) for a reader with or without the *Private* flag — judged where it really lies, every link followed,
     * the read deny list and the workspaces' lists included. `closed`: the refusal as a sentence for the model, null
     * when it may be read; `private`: it lies in a *Private* folder (a read of it binds the caller's conversation).
     * SDK 1.226 (ADR-0152): `foreign`: the folder with text from others it lies in, as the owner reads its name.
     * Never rejects: lists that cannot be read, a missing file or a path outside the vault answer `closed`.
     * SDK 1.257: `of`: what the caller holds, when it is not the file's text: its `name`, which a file that is gone has
     * too, something of the files in a `folder` (`''`: the whole vault) without knowing of which, or a word that may be a
     * path, a `guess`: closed only when the file is there.
     */
    judgeRead(path: string, opts: { readonly vaultId?: string; readonly mayReadPrivate: boolean; readonly of?: 'name' | 'folder' | 'guess' }): Promise<{ readonly closed: string | null; readonly private: boolean; readonly foreign?: string }>;
    /**
     * SDK 1.216 (ADR-0141): what a reader with or without the *Private* flag may read, from the lists as they are now.
     * Ask at every read and hand the answer on whole; undefined: there is no workspace and no gate.
     */
    access(mayReadPrivate: boolean): Promise<NotesAccess | undefined>;
    /** SDK 1.216 (ADR-0130): the same over the folders of all workspaces, for a reader that no workspace speaks for. */
    folderAccess(reader: NotesFolderReader): Promise<NotesFolders>;
    /**
     * Shows the user a change in the shared confirmation diff
     * and resolves whether they approved it. Nothing is written -- the
     * caller writes after a `true`. (SDK 1.15: a tool group whose write
     * rule is `confirm`.) The question waits until the user answers, without a time limit. SDK 1.265: `signal` ends it
     * and takes it out of the window. It rejects when the user could not be asked, or when the window went before he
     * answered: that is not a no.
     */
    confirmWrite(request: {
      path: string;
      before: string;
      after: string;
      readonly reason?: 'private-read';
      /** SDK 1.226 (ADR-0152): asked because the conversation read text from others: the sources, which the dialog names. */
      readonly foreign?: readonly string[];
      /** SDK 1.191: `create` for a new file (the dialog says *Create*); SDK 1.201: `reply` for words added to a thread of the note's comments (`after`, with an empty `before`); default `overwrite`. */
      readonly mode?: 'overwrite' | 'create' | 'reply';
      /** SDK 1.191: the vault the file lies in, named in the dialog; default the active vault, unnamed. */
      readonly vaultId?: string;
    }, signal?: AbortSignal): Promise<boolean>;
    /**
     * The open tab of a note (SDK 1.93, req-550): its buffer and whether it
     * holds unsaved changes, or null when the note is not open (or no editor
     * answered). Lets a plugin that writes a note at the file level wait for
     * the owner's save instead of competing with the buffer.
     */
    openTab(path: string, opts?: VaultOpOptions): Promise<{ readonly content: string; readonly dirty: boolean } | null>;
    /**
     * SDK 1.207: changes a note in its open tab and saves it from there, never the file under it. `change.before` is
     * the text `openTab` answered. The tab stays where it is, and so does the focus. The answer: `saved`, `unsaved`
     * (only the tab holds the change), `undone` (saving ended with the version on disk, so nothing holds it),
     * `refused` (nothing was changed: no tab, or it holds another text by now, so read it again) or `unanswered` (not
     * known: the window did not answer in time, a question about the save may still stand there).
     */
    writeOpenTab(path: string, change: OpenTabChange, opts?: VaultOpOptions): Promise<OpenTabOutcome>;
    /**
     * SDK 1.196: every open file with unsaved changes, asked of the editor now: a vault's by its vault-relative path,
     * one opened from outside any vault with `vaultId` null and its absolute path. Null when no editor
     * answered: that is no proof that nothing is unsaved, so a caller about to rewrite files refuses then.
     */
    unsavedTabs(): Promise<readonly { readonly vaultId: string | null; readonly path: string }[] | null>;
    /**
     * The daily note of `date` (`YYYY-MM-DD`) in the active vault, created
     * when it does not exist (SDK 1.115, req-680): the same creation path as
     * the owner's daily-note command and the quick capture — the daily
     * folder, the daily template, its placeholders — except that a template
     * line that is only the `{{time}}` heading is left out. Opens no tab and
     * takes no focus; the Files tree and a clean draft tab of that note
     * follow (the announced round). Answers the note's path and whether this
     * call created it; rejects without an active vault. SDK 1.223: while a notes
     * folder is chosen the note is there and not in the active vault, so read and
     * write it with `vaultId`.
     */
    ensureDailyNote(date: string): Promise<{ readonly path: string; readonly vaultId: string; readonly created: boolean }>;
    /** SDK 1.223: where `ensureDailyNote` has or would make the note of `date`; creates nothing. */
    dailyNotePlace(date: string): Promise<{ readonly path: string; readonly vaultId: string }>;
    /**
     * SDK 1.296: adds `text` with the time at the end of today's daily note, the way quick capture does: in the entry
     * block, into the open tab where that holds unsaved text, else into the file under the guard of every save.
     * `unsure`: the note is open and its tab did not answer, so it may hold the entry. Rejects where nothing was written;
     * the reason can name the folder of the note.
     */
    addDayEntry(text: string): Promise<'written' | 'unsure'>;
    /**
     * SDK 1.224: keeps the file as it is now before a tool of the plugin's replaces it: a note in its version history,
     * every other file in the recycle bin, the file itself staying in place. True when it is kept, or no file is
     * there. False: nothing was kept, or something else stands in place of one of its folders, so do not replace it. Rejects in a read-only folder.
     */
    keepVersion(path: string, opts?: VaultOpOptions): Promise<boolean>;
    /**
     * Tells the app that files of one vault changed on disk behind its
     * back (SDK 1.17 -- a plugin ran a tool that rewrites the working
     * tree, e.g. a git checkout). Runs the external-change round: the
     * Files tree reloads, the indexes follow and clean open tabs reload.
     * With paths the round is scoped to them; without, the whole vault is
     * re-read. `movedPaths` (SDK 1.200), in the order the files were moved:
     * an open tab of one follows it; list the old path as deleted and the
     * new one as changed too.
     */
    announceChanges(changes: {
      vaultId: string;
      changedPaths?: readonly string[];
      deletedPaths?: readonly string[];
      movedPaths?: readonly { readonly from: string; readonly to: string }[];
    }): void;
    /**
     * SDK 1.176 (D-308): files OUTSIDE every vault changed on
     * disk behind the app's back — absolute paths, e.g. the tickets of a
     * checkout that is no vault (req-725), which open as external tabs. No
     * index runs (no vault holds them); a clean open tab of one reloads, a
     * dirty one is marked "Changed on disk".
     */
    announceFileChanges(changes: { changedPaths: readonly string[]; deletedPaths?: readonly string[] }): void;
    /**
     * Stage binary bytes as a vault asset (the path of the editor's paste):
     * hash-named under `attachments/` beside `noteRelPath`, collisions
     * suffixed. `name` (SDK 1.249): the file keeps this name instead. Returns the path to reference, as the note
     * names it.
     */
    saveAsset(bytes: Uint8Array, ext: string, noteRelPath: string, opts?: VaultOpOptions & { readonly name?: string }): Promise<string>;
    list(opts?: VaultOpOptions): Promise<readonly VaultFileEntry[]>;
    /**
     * Flat walk of the vault's `.md` files, vault-relative and
     * forward-slash, dotfolders skipped. Feeds index scans (tags, tasks) —
     * much cheaper than `list`, which builds the full tree. `under` (SDK
     * 1.136, D-161) walks one folder instead of the whole vault.
     */
    listMarkdownFiles(opts?: MarkdownListOptions): Promise<readonly string[]>;
    /**
     * One index round over a vault's notes (SDK 1.135, D-161): the base lists
     * the vault once with each note's size and modification time, asks
     * `wants` per note, reads every wanted note once — one read at a time,
     * so a round never holds more than one of the main process's file
     * threads — and hands its text to `take`. Plugins that ask in the same
     * tick share the round: each note is read once for all of them. A
     * plugin that keeps the stamps of what it read answers `false` for an
     * unchanged note and so re-reads only what changed. Resolves with every
     * `.md` path of the vault at the round's listing (sorted, dotfolders
     * skipped, as `listMarkdownFiles`, and nothing git ignores); a note that
     * could not be read is listed but never taken, and `gaps` names it.
     * Rejects when the vault's own folder cannot be listed.
     */
    sweepNotes(request: NoteSweepRequest): Promise<readonly string[]>;
    /**
     * How many open comment threads on a note wait on the companion (SDK 1.105, req-654a, req-663,
     * ADR-0113): open threads whose last message is not Pia's, read from its review sidecar by
     * the base — a plugin never reads a sidecar itself. 0 when the note has no comments, cannot carry them, or its sidecar cannot be read.
     */
    openCommentCount(notePath: string, opts?: VaultOpOptions): Promise<number>;
    /**
     * The proposals that wait beside a note (SDK 1.244), in words for a model that gets the note's text: how many, for
     * which passages of `text`, and their old and new wording as data, cut short. `null`: none waits, or the comment
     * file cannot be read. The caller judges the comment file for its reader (`judgeRead`) before it passes them on.
     */
    waitingProposals(notePath: string, opts: VaultOpOptions & { readonly text: string }): Promise<string | null>;
    /** Absolute path of a vault-relative asset, or null when it escapes the vault. */
    resolveAssetPath(relativePath: string, opts?: VaultOpOptions): string | null;
    onChanged(cb: (event: VaultChangeEvent) => void): Unsubscribe;
    /**
     * Marks a vault as managed by THIS plugin (SDK 1.32; label = the
     * plugin's manifest name): the vault stays fully visible in the
     * Source control panel, but its mutating actions are refused as
     * "Managed by <name>" — the plugin owns the structured history.
     * One mark per plugin — marking again moves the claim; `null`
     * clears it (a re-detect that found nothing). SDK 1.45: a list marks
     * several vaults at once (the tickets plugin: a store checkout that is
     * a vault of its own and lies inside another); an empty list clears.
     */
    markManaged(vaultId: string | readonly string[] | null): void;
    /** The managing plugin's display name for a vault, or null. */
    managedBy(vaultId: string): string | null;
    /**
     * Registers an existing folder as a vault (SDK 1.33, T-0045) and
     * runs the full registry refresh round — the one click on "Register
     * as vault" for a repository the Source control panel's scan found
     * under a parent vault. Same rules as the picker: the folder's
     * basename becomes the name, an already-registered folder throws.
     */
    register(path: string): Promise<VaultRegistration>;
    /**
     * Claims documents of a vault for THIS plugin (SDK 1.44, E14-4c): their editor
     * save goes to `route.save` and every other write path is refused. One route per
     * plugin; a second call replaces the first; deactivation drops it.
     */
    routeDocuments(route: DocumentRoute): Unsubscribe;
  };

  /**
   * What a plugin reads of Drey's settings (ADR-0010). `onChange` (SDK 1.40) fires after every
   * successful write of them (Settings, an import), also of one that is not named here; a plugin
   * that mirrors part of it elsewhere (the tickets plugin pushes the
   * assistant LLM settings into its engine) re-syncs there instead of
   * only at activation. Unsubscribed automatically on deactivate.
   */
  readonly appConfig: {
    /** In a turn, what its profile and its model make of them. SDK 1.278: `as`, the same for another profile; throws where it is gone. */
    get(as?: TurnProfileRequest): MainAppSettings;
    onChange(cb: (settings: MainAppSettings) => void): Unsubscribe;
  };

  /**
   * The plugin's own config (`<userData>/plugins/<id>/config.json`). `get` answers `undefined` for a key without a value,
   * and also while another program holds the file. SDK 1.271: after such a miss a `set` of that key rejects when the file
   * has a value for it, until a `get` on this side has read it.
   */
  readonly config: {
    get<T>(key: string): Promise<T | undefined>;
    set<T>(key: string, value: T): Promise<void>;
  };

  /** The note save pipeline (ADR-0044 rule 4). */
  readonly save: { onNoteSaved(hook: SaveHook): Unsubscribe };

  /** The section-search seam: MCP's `vault_search`, the assistant and Search itself read it. */
  readonly search: {
    /** One provider at a time: while one is registered a second is refused and logged. Drey's own Search is that one. */
    registerSectionSearch(provider: SectionSearchProvider): Unsubscribe;
    /**
     * Pushes `search:changed` to the renderer (SDK 1.9): call after the
     * provider's index or styles changed so base surfaces (tag completion,
     * prefix colors) re-pull. Also fired by the host when a provider
     * registers or unregisters.
     */
    notifyChanged(): void;
    /** SDK 1.226: the registered provider, for a plugin that works over the same index; null when none is. */
    queryProvider(): SectionSearchProvider | null;
    /**
     * SDK 1.226: how tags look, asked at every pull. One plugin at a time: while one is registered a second is refused
     * and logged. Call `notifyChanged` after a change. Without one, tags keep their automatic colors.
     */
    registerTagStyles(styles: () => TagStyles): Unsubscribe;
  };

  /**
   * The task-index seam (SDK 1.11): one plugin owns the task grammar and
   * registers the provider here; base surfaces (the assistant's
   * `tasks_list` tool, MCP `tasks_list`) read through `queryProvider()`.
   * `null` = no task provider registered (the tools degrade or stay
   * unattached).
   */
  readonly tasks: {
    /** One provider at a time: while one is registered a second is refused and logged. */
    registerTaskQuery(provider: TaskQueryProvider): Unsubscribe;
    queryProvider(): TaskQueryProvider | null;
  };

  /**
   * The month budget per API key (SDK 1.149, req-871): report what a call or a run cost. `key: null`
   * books it on the key of the Assistant's own connection (nothing when that has none); a later report with the
   * same `ref` replaces the earlier one. Never rejects.
   */
  readonly usage: {
    addSpend(report: SpendReport): Promise<void>;
  };

  /** The plugin's part of Drey Service (SDK 1.213). */
  readonly service: PluginServiceApi;

  /**
   * The base's conversation stores (SDK 1.153, req-877, ADR-0133). `chatNotes` is the chat-note store over the
   * active vault's chats folder (ADR-0048): the store port (`list`, `read`, `create`, `append`) plus
   * what only a chat note can do (the provider session in `append`'s patch, an edit's outcome, *restart from
   * here*, the title). One instance for the app, so writers of the same note never interleave.
   * Only for the plugin with the id `assistant`, whose conversations these notes are; for every other one a call throws.
   *
   * `titles` (SDK 1.154, req-874) is the base's title service: hand it a conversation after its first exchange and
   * it asks the active model for a short title in the conversation's language, then writes it through the given
   * store with `ifTitle` — a title the owner set meanwhile stays, a malformed answer keeps the title it had. Runs on
   * the Assistant's connection, booked on its key; never rejects.
   */
  readonly conversations: {
    /** SDK 1.181 (D-313): `truncateFrom(id, turnIndex, words)` cuts only while that turn still holds `words`. */
    readonly chatNotes: ChatNoteStore;
    readonly titles: ConversationTitles;
    /**
     * SDK 1.223 (ADR-0149): the folders and workspaces of the project the running turn was sent from, `active` as it
     * was then, also when the user opened another project meanwhile; null outside a turn. A responder reads these, not
     * `vault.listVaults` and `vault.listWorkspaces`, which say what is in front now.
     */
    turnProject(): { readonly vaults: readonly VaultStatus[]; readonly workspaces: readonly RegisteredWorkspace[] } | null;
    /**
     * SDK 1.278 (ADR-0204): runs a turn, or a part of one, with a profile: its model answers and its rights hold for
     * every tool and every setting read in `work`, whatever becomes of the profile meanwhile. Rejects with a sentence for
     * the owner where the profile or its model is not there.
     */
    withProfile<T>(as: TurnProfileRequest, work: () => Promise<T>): Promise<T>;
    /** SDK 1.278: whether the profile of the running turn may use what the plugin adds to Pia; true outside a turn. */
    mayUse(pluginId: string): boolean;
    /**
     * SDK 1.160 (req-878, ADR-0133): registers who answers a turn — its `respond(turn, sink, signal)`. The base
     * starts the turn when a renderer asks (`api.conversations.startTurn`), streams what the sink gets to that
     * window, and aborts `signal` on Stop. Unregistered with the plugin.
     * SDK 1.181 (D-312): registered as this plugin's — another plugin starts a turn in one of its existing
     * conversations only when `responder.guests` names it. D-314: once written, resolve with `conversationId` and
     * put what fails later into `afterWrite`.
     */
    registerResponder(responder: ResponderImpl): Unsubscribe;
    /**
     * SDK 1.276 (ADR-0215): starts a turn on a responder of this plugin for a page outside Drey. It is marked `remote` and
     * reduced to what such a page may bring (`scopedTurn`). Never rejects.
     */
    runRemote(responderId: string, turn: TurnRequest, sink: TurnSink): Promise<TurnResult>;
    /**
     * SDK 1.293: what of these vault files may ride a turn, judged as those a window attaches, each with its text or with
     * the line that says what it is. Ask it inside the turn: the reader is the model that answers.
     */
    admitFiles(files: readonly { readonly path: string }[], signal?: AbortSignal): Promise<AdmittedAttachments>;
    /**
     * SDK 1.285 (ADR-0227): starts a turn on a responder of this plugin that no window sent, with all a turn of a window
     * may bring. Never rejects.
     */
    runOwn(responderId: string, turn: TurnRequest, sink: TurnSink): Promise<TurnResult>;
    /** SDK 1.276: Stop for a turn of `runRemote`, SDK 1.285 and of `runOwn`. */
    stopRemote(turnId: string): void;
    /**
     * SDK 1.199 (D-293, ADR-0141): whether chat `chatId` of the conversation target `targetId` (this plugin's own; the
     * host does not check whose it is)
     * (`ConversationThread.id`) has read *Private* content, or is gone. The base keeps the chat's draft off the disk
     * unless the answer is `open`. A rejection, or no answerer, counts as `unknown`. Unregistered with the plugin.
     */
    registerTargetPrivacy(targetId: string, answer: (chatId: string) => Promise<ConversationPrivacy>): Unsubscribe;
  };

  /**
   * The LLM transport facade (transport stays base; feature logic is
   * plugin-side since ADR-0044).
   */
  readonly llm: {
    enabled(): boolean;
    /**
     * One completion through the active provider (ADR-0047); rejects when
     * disabled (ADR-0014: no timeout — cancel via the renderer's
     * `llm.cancelTask(taskId)`). Returns the result shape so a provider's
     * session handle / usage / tool trace can flow through; the text is
     * `.text`. SDK 1.297: `.contextWindow` where an agent program names the window of its model.
     */
    chat(messages: readonly ChatMessage[], options?: MainChatOptions): Promise<LlmChatResult>;
    /**
     * The tools a call with these options would offer (SDK 1.96): the plugin's own, the vault
     * set and the external ones, merged exactly as `chat` merges them for the request. Read
     * without a request — it runs nothing and reaches no endpoint — so a caller can size its
     * prompt's budget against the definitions and record what the model is given (the companion's
     * turn manifest does, req-581). Empty for a call without tools.
     */
    toolSpecs(options?: MainChatOptions): readonly ToolSpec[];
    /**
     * SDK 1.226 (ADR-0152): asks the user before a tool of the plugin's own acts in a conversation that read text from
     * others: the dialog shows `args` whole and names the sources (`foreign`). Null: he agreed; else the refusal the
     * model reads, also where nobody can be asked. The vault set and the tool groups ask by themselves.
     */
    confirmCall(call: {
      readonly tool: string;
      readonly args: Readonly<Record<string, unknown>>;
      readonly foreign: readonly string[];
      readonly signal?: AbortSignal;
    }): Promise<string | null>;
    /**
     * SDK 1.252 (ADR-0186): picture files, each by its absolute path, as they go to the model of a call (`MainChatOptions.attachments`): drawn anew,
     * smaller, without what a file says of its place and camera; null for one that gives no picture. Null altogether:
     * the model sees no pictures, and none may go to it; then no file was opened. Rejects where that could not be found out, and when `taskId`
     * is stopped.
     */
    picturesFor(files: readonly string[], options?: Pick<MainChatOptions, 'model' | 'taskId'>): Promise<readonly (ChatAttachment | null)[] | null>;
    /**
     * SDK 1.252 (ADR-0186): at most the first `count` pages of a PDF, as `picturesFor` gives files; none where they cannot be drawn.
     * SDK 1.273: the whole file as one attachment of the kind `pdf`, for a model that takes PDFs (`capabilities().pdfAttachments`).
     */
    pagesFor(file: string, count: number, options?: Pick<MainChatOptions, 'model' | 'taskId'>): Promise<readonly ChatAttachment[] | null>;
    /** What the ACTIVE provider can and cannot do (ADR-0047 capability descriptor). */
    capabilities(): LlmCapabilities;
    /**
     * SDK 1.160 (req-878): cancels the generation running under `taskId` (`MainChatOptions.taskId`) — what the
     * renderer's `llm.cancelTask` does, for a responder whose turn's `signal` aborted. An id not running yet is
     * remembered, so its next call starts cancelled. Answers whether one was running.
     */
    cancelTask(taskId: string): boolean;
  };

  /**
   * The plugin's namespaced renderer bridge. `handle(method, fn)` registers
   * into this plugin's allowlist; a second handler for a method is refused
   * and logged. `emit(event, data)` pushes to the plugin's renderer side.
   */
  readonly ipc: {
    /** `windowId`: the window that called, for `emitTo` and for a dialog of its own. */
    handle(method: string, fn: (payload: unknown, windowId: number) => unknown): void;
    emit(event: string, data?: unknown): void;
    /**
     * SDK 1.196: pushes an event to one window only, named by the `windowId` a
     * `handle` handler gets. A window that is gone gets nothing, and no other window does either.
     */
    emitTo(windowId: number, event: string, data?: unknown): void;
  };

  /**
   * SDK 1.163 (req-883, ADR-0133): the plugin's conversation tools, one provider per group — offered to a model call
   * that names the group (`MainChatOptions.toolGroups`), and on Drey's MCP server with `mcp`. Unregistered with the
   * plugin. A group already registered is refused and logged (the earlier one stays; the returned function does
   * nothing); a tool name another provider already offers keeps the earlier one.
   */
  readonly tools: {
    register(provider: ConversationToolProvider): Unsubscribe;
  };

  /**
   * SDK 1.236 (ADR-0163): documents of the plugin that take comments like a note. The four comment tools of Drey's MCP
   * server and of the Assistant then find them as `<plugin id>://<id>`. The plugin keeps the comments and decides what
   * sending means; what the user has not sent no tool sees, and no tool can confirm, accept or send back. A later
   * registration of the plugin replaces its earlier one.
   */
  readonly comments: {
    registerDocuments(source: CommentDocumentSource): Unsubscribe;
  };

  /** SDK 1.253 (ADR-0184): the plugin that makes draw.io drawings from Mermaid text and draws the picture of a changed one. */
  readonly drawings: DrawingsApi;

  /**
   * SDK 1.243 (ADR-0175): guides, the instructions a model reads when it needs them. `register` offers one of the
   * plugin's; it goes with the plugin, so a plugin that is off is not mentioned. `list` gives all guides there are now,
   * the base's first and the others by id, for the prompt of a call with `MainChatOptions.guides`.
   * `read` (SDK 1.263) answers a call of `guide_read` in a tool loop the plugin runs itself, not through `ctx.llm`: the
   * same text as in the Assistant's chat. What does not work is an answer that starts with `Error:`.
   */
  readonly guides: {
    register(guide: PluginGuide): Unsubscribe;
    list(): readonly GuideEntry[];
    read(call: GuideCall): Promise<string>;
  };

  /** SDK 1.267 (ADR-0204): what the plugin adds to Pia. It goes with the plugin. */
  readonly abilities: PluginAbilities;

  /** SDK 1.276 (ADR-0215): the owner's chats with Pia, for a page of his that the plugin serves. */
  readonly chats: PluginOwnerChats;

  /** SDK 1.270 (ADR-0208): what Pia remembers about the owner and about the project in front. */
  readonly memory: PluginMemory;

  /** SDK 1.273 (ADR-0211): models the plugin brings for Pia. They go with the plugin. */
  readonly models: PluginModels;

  /** SDK 1.250 (ADR-0181): the owner's skills, as far as a model may have them; SDK 1.299 (ADR-0235): for an agent, and who has one. */
  readonly skills: PluginSkills;

  /**
   * The companion-layers seam (SDK 1.96, req-581; ADR-0118, ADR-0044): the
   * plugin that holds the companion registers one provider — the layers a
   * turn runs on, the memory card a proposed line goes to, the tools the
   * layers name — and a plugin that runs a conversation reads it and builds
   * its turns on them. One provider: a later registration replaces the
   * earlier, deactivation drops it. `layersProvider()` is null when no
   * plugin offers a companion.
   */
  readonly companion: {
    registerLayers(provider: CompanionLayersProvider): Unsubscribe;
    layersProvider(): CompanionLayersProvider | null;
    /** SDK 1.279 (ADR-0208): what your plugin keeps back until he says yes changed, or a line of Drey's memory was settled there. The Memory page reads anew. */
    memoryChanged(): void;
  };

  /**
   * SDK 1.194 (owner, 2026-12-22): the base's read-only repository tools (`repo_list`, `repo_grep`, `repo_read`,
   * `git_log`) for a turn a plugin runs itself, outside `ctx.llm.chat`: the companion's own conversation. The
   * repositories of the open workspace are offered as the one read point releases them to the reader (ADR-0141):
   * not one on the *Deny* list, and one on the *Private* list only for a reader with the flag. The host decides
   * the reader, as for `ctx.llm.chat`: the Assistant's connection as it is now, with `model` (absent = the
   * connection's own); for Pia's turn through a harness (`route`, from the tickets plugin only) that route's own flag instead. `withoutPrivate` only
   * narrows it. A call through `ctx.llm.chat` opts in with `repoTools` instead.
   */
  readonly repoTools: {
    /** The released repositories by name, and the four definitions over them; no repository, no definition. */
    offer(turn?: RepoToolsTurn): { readonly repositories: readonly string[]; readonly specs: readonly ToolSpec[] };
    /**
     * Runs one call over the repositories released to this reader now; a refusal is the tool's own `Error: …`.
     * `private`: the call was let through on a repository that holds a *Private* folder, which binds the conversation.
     * SDK 1.226 (ADR-0152): `foreign`: the folders with text from others it read.
     */
    run(call: RepoToolsTurn & { readonly name: string; readonly argsJson: string; readonly signal?: AbortSignal }): Promise<{ readonly text: string; readonly private?: true; readonly foreign?: readonly string[] }>;
  };

  /**
   * The command-run seam (SDK 1.177, req-988; ADR-0044): the plugin that owns the terminal's
   * PTYs registers the one runner, a plugin that offers a command to run hands it over. Only the plugin with the
   * id `terminal` may register; for every other one the call throws. `commandRunner()` is null when none is there.
   */
  readonly terminal: {
    registerCommandRunner(runner: CommandRunner): Unsubscribe;
    commandRunner(): CommandRunner | null;
  };

  /**
   * SDK 1.246 (ADR-0177): the pages the Assistant reads in tabs. The plugin with the id `browser` registers the reader;
   * for every other one the call throws. `answer` hands on what the owner pressed on the card of a page that waits;
   * false: it waits no more.
   */
  readonly webTabs: MainWebTabsApi;

  /**
   * The host's message catalog and ICU runtime (SDK 1.46, ADR-0091) for
   * the strings a plugin's main side shows — native dialog text, tool
   * results a user reads. Same shape as the renderer's `api.i18n`.
   */
  readonly i18n: PluginI18nApi;

  /** Structured log line into the field log, prefixed with the plugin id. */
  readonly log: (message: string, level?: 'info' | 'warn' | 'error') => void;
}

/** The shape a plugin's `main` entry must default-export. */
export interface MainPluginModule {
  /** Longer than 30 seconds counts as failed; what it registers after that is taken back at once. */
  activate(context: MainPluginContext): void | Promise<void>;
  /**
   * After the host has taken back all registrations. At a quit the plugins end at the same time and are waited for two
   * seconds in all: enough to end a program, no place to save something.
   */
  deactivate?(): void | Promise<void>;
}
