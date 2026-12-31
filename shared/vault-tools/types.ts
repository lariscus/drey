/**
 * What the vault tools share (ADR-0071): the result shape, what a tool
 * needs from the rest of the app, and what one call may do.
 */
import type { ConversationPrivacy } from '../conversation';
import type { LineMatcher } from '../note-search';
import type { AppConfig } from '../app-config';
import type { CommentDocuments } from '../comment-documents';
import { isFolderRuleError } from './access-refusals';
import type { OpenTabChange, OpenTabOutcome } from '../change-in-tab';
import type { RenameLinksRequest, RenameLinksResult, VaultFileEntry, VaultStatus } from '../ipc-api';
import type { ChatAttachment } from '../llm';
import type { OfficeMaker, OfficeReader } from '../office-files';
import type { PdfReader } from '../pdf-text';
import type { LookSession, PictureMaker } from '../pictures';
import type { DrawingEngine, SectionSearchProvider, TaskQueryProvider } from '../plugin-api';
import type { VaultAccess } from './access';
import type { ClosedToTools } from './closed';
import type { DayNotes } from './day-notes';
import type { HeldSpan } from '../review';
import type { StepWrite } from '../change-steps';
import type { ErrandCall } from './errand';
import type { GivenTexts } from './given';
import type { PictureInsert } from './insert-picture';
import type { LinkWriteOptions, TravelTest } from '../link-rewrite/rewriter';
import type { SidecarChange } from '../review';
import type { LinkReplacement } from '../link-scan';

/** JSON-Schema-ish tool descriptor, as MCP `tools/list` returns it. */
export interface McpToolDef {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

/** A single content block of a `tools/call` result. */
export interface McpTextContent {
  type: 'text';
  text: string;
}

export interface McpToolResult {
  content: McpTextContent[];
  /** The pictures the call shows its model, beside the text that names them; never sent to an MCP client. */
  pictures?: readonly ChatAttachment[];
  isError?: boolean;
  /**
   * The read point's word: this call let through something of a *Private* folder (a read, a name a listing, a search
   * or the task list showed) — what binds its conversation to connections allowed to read *Private*. Never sent to an
   * MCP client.
   */
  private?: true;
  /**
   * The folders with text from others this call let something of through, by the names the owner reads (ADR-0152): the
   * conversation then asks before a change that cannot be taken back (ADR-0225). Never sent to an MCP client.
   */
  foreign?: readonly string[];
  /** The id of the one vault this call worked in; absent: in several, or in none. Never sent to an MCP client. */
  vault?: string;
  /**
   * The call was refused by a rule (a folder closed to the caller or one it may only read, the secret list, a *Never
   * read* list, the app's own folders), where another error is a failure: for the host's record. Never sent to an MCP client.
   */
  refused?: true;
  /** Where a `vault_move` put the entry (vault-relative), for a caller of Drey's own; never sent to an MCP client. */
  movedTo?: string;
}

/**
 * Asked before a change to a file hits disk, unless the caller writes
 * without asking. `vaultId` / `vaultName` are present when the change
 * targets a vault other than the active one.
 */
export type ConfirmWrite = (request: {
  path: string;
  before: string;
  after: string;
  mode: 'overwrite' | 'append';
  /** There is no such file yet; the dialog says so. */
  creates?: true;
  vaultId?: string;
  vaultName?: string;
  /** Set when the built-in assistant asks; the dialog names it. */
  origin?: 'assistant';
  /** ADR-0141 rule 3: asked because the conversation read *Private*; the dialog says so. */
  reason?: 'private-read';
  /** Asked because the conversation read text from others (ADR-0152): the sources, which the dialog names. */
  foreign?: readonly string[];
}, signal?: AbortSignal) => Promise<boolean>;

/** Asked before a move or a delete — a change a diff cannot show. */
export type ApproveAction = (request: { tool: string; args: Record<string, unknown>; reason?: 'private-read'; foreign?: readonly string[]; outside?: true }, signal?: AbortSignal) => Promise<boolean>;

/** The slice of `VaultManager` the tools use. */
export interface ToolVault {
  listVaults(): VaultStatus[];
  getActiveVaultId(): string | null;
  listFiles(vaultId?: string): Promise<VaultFileEntry[]>;
  listMarkdownFiles(vaultId?: string): Promise<string[]>;
  /**
   * The notes a search covers: those of {@link listMarkdownFiles} git does not ignore (ADR-0116), and the folders that
   * could not be read. Rejects when the vault as a whole cannot be. Absent: a search covers every note.
   */
  searchableNotes?(vaultId?: string): Promise<{ readonly paths: readonly string[]; readonly unread: readonly string[] }>;
  /** Every note with the time its file was changed. Absent: `vault_list` takes no `changed_since`. */
  listMarkdownStats?(vaultId?: string): Promise<ReadonlyArray<{ path: string; mtimeMs: number; size: number }>>;
  readFile(relativePath: string, vaultId?: string): Promise<{ content: string; modifiedMs: number }>;
  /**
   * The bytes of one file, null when it has more than `maxBytes`; rejects like {@link readFile}, also for a file with a
   * second name on disk. Absent: this host reads text alone.
   */
  readBytes?(relativePath: string, vaultId: string, maxBytes: number): Promise<Uint8Array | null>;
  writeFile(
    relativePath: string,
    content: string,
    vaultId?: string,
    /** What the write checks inside the save lock; a file that is not as the writer read it rejects with `NoteChangedError`. */
    opts?: LinkWriteOptions,
  ): Promise<number>;
  deleteEntry(relativePath: string, vaultId?: string): Promise<{ trashed: boolean }>;
  /** A note's MRSF review sidecar as text, `null` when it has none (ADR-0113). Absent: no comment tools work. */
  readReviewSidecar?(notePath: string, vaultId?: string): Promise<string | null>;
  /**
   * Changes a note's review sidecar: under the note's save lock (every process of this computer takes it) the file is
   * read, `change` makes its new text from it, and that is written atomically; `null` removes the file, the same text
   * writes nothing. There is no write of a whole sidecar: that would drop what another writer said meanwhile.
   */
  changeReviewSidecar?(notePath: string, change: SidecarChange, vaultId?: string): Promise<void>;
  /**
   * req-540: where `relativePath` really lies after following every link, relative to the vault's own
   * real root; `null` when it lies outside the vault. Rejects when nothing is there. Every host answers it: without
   * it a link into a closed folder is judged by its name alone (`packages/workspace/src/deny/real-place.ts`).
   */
  realPath(relativePath: string, vaultId: string): Promise<string | null>;
  /**
   * M-c: {@link realPath} of many paths at once, the vault's root resolved once; a path that cannot be resolved
   * (gone) stands as itself. Absent: each is resolved with `realPath`.
   */
  realPaths?(relativePaths: readonly string[], vaultId: string): Promise<readonly (string | null)[]>;
  /**
   * D-274: whether anything stands at `relativePath`, a link that leads nowhere included (an `lstat`): a
   * path whose link leads nowhere is neither read nor written. Rejects when that cannot be told.
   */
  entryExists(relativePath: string, vaultId: string): Promise<boolean>;
  /**
   * Whether the file at `relativePath` has a second name on disk (a hard link, D-337); false for a folder or a file
   * that does not exist. A hard link has no "where it points", so where a change to it lands cannot be told
   * (`landingOf` rejects, ADR-0141 rule 3 asks). Absent: every file counts as having one name.
   */
  linked?(relativePath: string, vaultId: string): Promise<boolean>;
  /** Keeps a picture beside the note that will show it and answers its path from there; {@link dropAsset} takes it back. Absent: this host keeps none. */
  saveAsset?(bytes: Uint8Array, ext: string, noteRelPath: string, vaultId?: string): Promise<string>;
  dropAsset?(stored: string, noteRelPath: string, vaultId?: string): Promise<void>;
  /** How long a file is, in bytes; null: there is none. Absent: no drawing is read or changed. */
  fileSize?(relativePath: string, vaultId: string): Promise<number | null>;
  /** Writes a file that is not there yet, its folders with it; false: something stands at that path. Absent: this host writes text alone. */
  createBytes?(relativePath: string, vaultId: string, bytes: Uint8Array): Promise<boolean>;
  /** Writes it only while it still holds `replaces`; else it rejects with `NoteChangedError`. */
  replaceBytes?(relativePath: string, vaultId: string, bytes: Uint8Array, replaces: Uint8Array): Promise<void>;
  /** Whether the file exists and is not UTF-8: no change of it is offered or suggested, since its write is refused. */
  otherEncoding?(relativePath: string, vaultId: string): Promise<boolean>;
}

/**
 * The editor's open tabs (ADR-0071). A tool reads the buffer of an open
 * file and puts a change into its tab; a file that is not open is read
 * and written on disk.
 */
export interface OpenDocs {
  /**
   * The buffer (LF line ends) of `path` when it is open in a tab, else `null`; `changes`: where the tab holds the
   * note's open changes in it (D-279).
   */
  peek(vaultId: string, path: string): Promise<{ content: string; dirty: boolean; changes?: Record<string, HeldSpan[]> } | null>;
  /** Every open vault file with unsaved changes. */
  dirty(): Promise<{ vaultId: string; path: string; content: string }[]>;
  /** Makes a change in the open tab, `save` also writes it to disk; `refused` when the tab holds another text than `change.before`. */
  apply(
    vaultId: string,
    path: string,
    change: OpenTabChange,
    options: { save: boolean; origin: string; reveal: boolean },
  ): Promise<OpenTabOutcome>;
  /**
   * Exchanges links in the open tab's text as it is now, unsaved (ADR-0059); false when no tab took it, null when
   * the window gave no answer in time, so it is not known.
   */
  relink(vaultId: string, path: string, replacements: LinkReplacement[]): Promise<boolean | null>;
  /**
   * Whether the tabs that save by themselves (a drawing's editor) have everything of this file on disk; they write what
   * waits first. Absent or without a window: nothing is open.
   */
  settle?(vaultId: string, path: string): Promise<boolean>;
  /** The file was moved on disk: its tab follows. */
  moved(vaultId: string, from: string, to: string): Promise<void>;
  /** The file was deleted on disk: its tab closes. */
  closed(vaultId: string, path: string): Promise<void>;
}

/** Everything the tool set is built over. */
export interface VaultToolDeps {
  vault: ToolVault;
  /**
   * The section index (the tags plugin); `null` degrades a tag search with a clear error. Absent: this host
   * has none at all (Drey Service), and no `tags` filter is offered.
   */
  getSearchProvider?: () => SectionSearchProvider | null;
  /** Runs a model's regular expression where one that does not come back can be stopped. Absent (Drey Service): in this process. */
  matchLines?: LineMatcher;
  /** Reads the text of a PDF. Absent (Drey Service): `vault_read` says that a PDF is no text file. */
  pdf?: PdfReader;
  /** Reads and makes Word and Excel files. Absent (Drey Service): they are no text files, and none is made. */
  office?: { readonly reader: OfficeReader; readonly maker: OfficeMaker };
  /** Makes the picture a model is shown. Absent (Drey Service): there is no `vault_look`. */
  pictures?: PictureMaker;
  /** The task index (the tasks plugin); `null` degrades `tasks_list`. */
  getTaskProvider: () => TaskQueryProvider | null;
  /** `mcp.yolo`: the write rule of a call that names none. `templates`: the folders no report is filed in. */
  getConfig: () => { readonly mcp: Pick<AppConfig['mcp'], 'yolo'>; readonly templates?: Pick<AppConfig['templates'], 'dir' | 'promptsDir'> };
  /** Who makes and draws draw.io drawings; null or absent: no tool for drawings is offered. */
  drawings?: () => DrawingEngine | null;
  confirmWrite: ConfirmWrite;
  approve: ApproveAction;
  /** Whether anyone can be asked now; false: a change that has to be asked is refused with that reason. Absent: yes. */
  mayAsk?: () => boolean;
  /** Whether Drey quits: then every changing tool is refused, because what guards the files goes too. */
  closing?: () => boolean;
  /** Where daily notes are kept while a notes folder is chosen (ADR-0149). Absent (Drey Service): a day's note lies where the call says. */
  dayNotes?: DayNotes;
  /** SDK 1.222: what a plugin closes to tools; absent: nothing. */
  closedToTools?: ClosedToTools;
  /** A rename that keeps links intact (ADR-0059); `mayTravel` decides which attachments go along with a moved note. */
  rename: (request: RenameLinksRequest, mayTravel: TravelTest) => Promise<RenameLinksResult>;
  /** Files changed or went away in one vault: index events and the renderer push. */
  announce: (changes: {
    vaultId: string;
    changedPaths: string[];
    deletedPaths: string[];
  }) => void;
  /** Something moved in a vault: rebuild its indexes and refresh the tree. */
  announceRefresh: (vaultId: string, moved: { readonly from: string; readonly to: string }) => void;
  /** A comment tool changed a note's review sidecar: an open Comments panel reads it again (ADR-0113). */
  announceReview?: (vaultId: string, notePath: string) => void;
  /** The documents of plugins that take comments (ADR-0163). Absent: the comment tools know notes alone, and say so. */
  documents?: CommentDocuments;
  /** Absent (no window, a spec): every tool works on the files on disk. */
  openDocs?: OpenDocs;
  /** Keeps the text before a change of a note, so that the owner can see and undo it. Absent (Drey Service): nobody keeps it. */
  steps?: StepKeeper;
  /** A call that had read text from others (ADR-0152) wrote this file: the line above a skill's draft says so. */
  wroteAfterForeign?: (note: { readonly vaultId: string; readonly path: string }, sources: readonly string[]) => Promise<void>;
}

/**
 * The `vaultId` of a file that belongs to no vault: a tab that was never
 * saved. It exists in the editor only — a tool reads and changes it
 * through its tab and never touches the disk for it.
 */
export const NO_VAULT = '';

/** One file a call may read and change whatever its vault scope says. */
export interface ScopeFile {
  /** A registered vault, or {@link NO_VAULT} for a tab outside every vault. */
  vaultId: string;
  /** Vault-relative — or, with {@link NO_VAULT}, the tab's own name. */
  path: string;
  /**
   * Live edit (ADR-0049): a change goes into the file's open tab at once,
   * without the diff dialog and without saving.
   */
  live?: boolean;
  /**
   * A live file's text as the model last saw it. A caller that passes a box gets a guard:
   * an overwrite of a text that differs is refused once (the text has changed under the model),
   * and every change the call makes moves the box on.
   */
  liveSeen?: { text: string };
}

/**
 * The built-in Assistant's ask (ADR-0113, req-404; req-830): a change to an
 * existing Markdown note becomes a change that waits in its sidecar instead of a
 * write — one `vault_edit` call is one change, with its required `why`.
 * `drafts` holds the proposed text per note and the note's text it was made from, so a second edit of the same ask
 * builds on the first; `ids` the changes this ask wrote, by note (they follow
 * the ask's text). The runs of changed words are the places of one change
 * (ADR-0124), and a diagram is written live with a change record (req-654).
 */
export interface SuggestSession {
  readonly author: string;
  /**
   * req-829: a review pass signed by a profile. Its changes only ever become suggestions (a file that
   * cannot carry them is refused, never written), and a change that would act on another author's open
   * suggestion is refused with its own message before the store is asked (since D-286 the store refuses
   * such a call too, for every author).
   */
  readonly reviewer?: boolean;
  readonly drafts: Map<string, { readonly note: string; readonly text: string }>;
  readonly ids: Map<string, Set<string>>;
}

/** One change a call made to a file. */
export interface VaultFileChange {
  vaultId: string;
  path: string;
  before: string;
  after: string;
  /** The step the change is kept in; absent: it is in none. */
  step?: string;
  /** Of a drawing: the change record beside it, and how many of its parts changed. */
  record?: string;
  places?: number;
}

/** Where the text before a change is kept (`shared/change-steps`). */
export interface StepKeeper {
  /** Before the write; rejects when the text cannot be kept. `drop` takes the record back when the write did not happen. */
  record(note: { readonly vaultId: string; readonly path: string }, write: StepWrite): Promise<{ readonly stepId: string; drop(): Promise<void> }>;
  /** The write is made. */
  written(note: { readonly vaultId: string; readonly path: string }): void;
}

/**
 * A call whose changes to existing notes are written at once, because the owner asked for them: all of one request are
 * one step per note. `created`: the notes the request made itself, each with the text it left: while a note still reads
 * so, a later change of the request is no change to him.
 */
export interface StepSession {
  readonly request: string;
  readonly created: Map<string, string>;
}

/** Whether a call may change files, and whether it asks first. */
export type VaultWriteRule = 'off' | 'confirm' | 'auto';

/**
 * Per-vault write rights (req-167, ADR-0094): who calls, and
 * the vaults it may change. Drey Service hands every worker call one, built
 * from the run's workspace and persona; Drey's own callers never do.
 */
export interface VaultWriteGrant {
  /** The caller as the refusal names it — a persona id. */
  readonly who: string;
  /** The vault ids it may change; every other vault is read-only for it. */
  readonly vaults: readonly string[];
}

export interface ToolReach {
  readonly vaults: readonly VaultStatus[];
  readonly activeVaultId: string | null;
}

/** What one call — or one tool listing — is allowed. */
export interface VaultCallOptions {
  /**
   * The vaults this call may touch (the turn's vaults). Absent:
   * every registered vault. A `vault` argument outside it is refused.
   */
  scope?: readonly string[];
  /** How many characters one answer may have, where the caller knows the model's window; absent: the cautious number. */
  resultChars?: number;
  /**
   * The vaults and the active one as they were when the request started: a request that still runs when another
   * project is opened keeps its own and never gets that one's. Absent: read at every call (a connected program).
   */
  reach?: ToolReach;
  /** The call has its `files` and nothing beside them: `access` still judges those, and opens no vault. */
  filesOnly?: boolean;
  /** Absent: `mcp.yolo` decides between `auto` and `confirm`. */
  write?: VaultWriteRule;
  /**
   * Per-vault write rights (req-167): a change to a vault outside
   * `grant.vaults` is refused with `Error: <who> may not write vault
   * "<id>" (allowed: read)`, whatever `write` says. Absent: `write` alone
   * decides.
   */
  grant?: VaultWriteGrant;
  /** Tools this caller is neither offered nor may call (Drey Service leaves out `vault_delete` and `tasks_list`). */
  exclude?: readonly string[];
  /** Who writes, for the local note history. Default `mcp`. */
  origin?: 'mcp' | 'assistant';
  /**
   * The name a comment reply is signed with (ADR-0113: the persona's).
   * Absent: the name its `suggest` session signs with, else "Pia" for the built-in assistant and
   * "MCP client" for every other caller.
   */
  author?: string;
  /** Present: the call takes pictures, so `vault_look` is offered. Absent for a program on the MCP server and for a worker. */
  look?: LookSession;
  /** Present: `vault_insert_picture` is offered while the call writes at once: the owner sees the conversation, and the picture before it is written (ADR-0190). */
  insert?: PictureInsert;
  /** Present: a change to an existing Markdown note becomes suggestions (req-404). */
  suggest?: SuggestSession;
  /** Present: a change to an existing Markdown note is written at once, with the text before kept as this request's step. */
  steps?: StepSession;
  /** The texts this request gave its model: a passage it names is looked up there. Absent: only copied text is replaced. */
  given?: GivenTexts;
  /**
   * The app's own folders — `chats/` and `.drafts/` — stay out of
   * listings and searches and cannot be changed (the assistant; a
   * connected program sees the vault as it is).
   */
  protectAppFolders?: boolean;
  /**
   * req-581: paths — in whatever vault — this call's tools
   * may read and never change, move or delete. They change only through a
   * card the owner confirms: the companion's `memory.md`, which a note turn
   * proposes a line for instead of writing. Unlike the app's own folders
   * they stay listed and searchable.
   */
  readOnlyPaths?: readonly string[];
  /**
   * req-540: the read deny list applies — secrets, keys, credential and token files and
   * binaries are neither listed nor read, and a link is judged by where it points (`shared/read-deny`).
   * Pia's reads carry it; absent for every other caller.
   */
  denyList?: boolean;
  /**
   * Whose rights decide which attachments go along with a moved note, where the call itself is the owner's click on
   * a proposal: he confirmed the note, not the files it links to. Absent: the call's own.
   */
  attachments?: Pick<VaultCallOptions, 'access' | 'denyList'>;
  /**
   * The read point — the right the owner set per folder (*Allow*, *Private*, *Deny*) as the running request's
   * reader reads it, for every vault a workspace names (`./access`). A vault it names is in reach whatever `scope` says (the
   * reach comes from the right, decision 4), and every list, search, read, comment and change in it asks the
   * gate; a vault it does not name is bounded by `scope` as before (decision 7). Absent: no gate (a connected
   * program, the crew).
   */
  access?: VaultAccess;
  /**
   * Whether a chat note of the active vault read something *Private* (ADR-0226): the call then may look into his chats, each
   * judged by itself. Absent: a record is closed as a whole (a program on the MCP server, a worker, an errand).
   */
  chats?: (vaultId: string, path: string) => Promise<ConversationPrivacy>;
  /** ADR-0141 rule 3: the conversation read *Private* — each change outside it is then asked (`ToolScope.writeAsks`). */
  bound?: () => boolean;
  /** The sources of text from others the conversation read before this call (ADR-0152); while there is one, a change is asked whatever `write` says, but for one he can take back (ADR-0225). */
  foreign?: () => readonly string[];
  /** Files in scope beside the vaults of `scope` (the attached note); always changeable — a rule of `off` asks instead. */
  files?: readonly ScopeFile[];
  /**
   * Present: the call is the run of one errand (ADR-0176). `errand_write` puts its result at the place the owner pressed;
   * every other change to a note waits as a proposal (`suggest`, without `steps`), a new note is always asked.
   */
  errand?: ErrandCall;
  /** The names that call this caller in a note: `vault_read` then says which lines do, and that they are no order. */
  errandNames?: readonly string[];
  /** Told about every change this call made, after it was applied. */
  onChange?: (change: VaultFileChange) => void;
  /**
   * The call's cancellation signal (SDK 1.36, ADR-0071): an
   * already-aborted call refuses to run (rejecting with an
   * `AbortError`-shaped error), and every wait on the user — the diff
   * confirm, a move or delete approval — races against it. Absent for
   * programs on the MCP server: they have their own cancellation.
   */
  signal?: AbortSignal;
}

export function ok(text: string): McpToolResult {
  return { content: [{ type: 'text', text }] };
}

/** A failed call. The text says what was wrong and how to correct it. */
export function fail(text: string): McpToolResult {
  return { content: [{ type: 'text', text }], isError: true };
}

/** A call a rule stops: {@link fail}, marked as refused for the host's record. */
export function refuse(text: string): McpToolResult {
  return { ...fail(text), refused: true };
}

/** A failure told with `text`: refused where a folder rule threw it on the way to the disk. */
export function failBy(error: unknown, text: string): McpToolResult {
  return isFolderRuleError(error) ? refuse(text) : fail(text);
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}
