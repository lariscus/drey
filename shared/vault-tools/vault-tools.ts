/**
 * The vault tool set (ADR-0021, recut in ADR-0071, moved into `shared/` by
 * req-167): one implementation over the `ToolVault` port for every caller —
 * programs connected to Drey's MCP server and the built-in assistant's tool
 * loop (Drey's main process, over `VaultManager`), and the workers of Drey
 * Service's vault MCP (over the files on disk, ADR-0094). The tools live
 * beside this file, one concern per file; this class decides what a caller
 * is offered and routes a call.
 *
 *  - `vault_list`, `vault_search`, `vault_read`, `vault_comments` — read;
 *  - `vault_look`: a picture, for a call whose model may be shown one;
 *  - `vault_comment_add`, `vault_comment_reply`, `vault_comment_resolve` — a note's comments
 *    (its review sidecar, ADR-0113) and those of a document a plugin
 *    registered (ADR-0163), offered beside the reading tools: they
 *    never change the note, so neither the write rule nor a grant gates them; a folder that is closed to
 *    the caller or Read only takes none;
 *  - `vault_edit`, `vault_write`, `vault_move`, `vault_delete` — change;
 *  - `vault_insert_picture`: a picture of a web page the conversation opened, after the owner's press;
 *  - `vault_calendar_file`: a calendar file, written by Drey from the entries a model names;
 *  - `vault_word_create`, `vault_excel_create`: a new Word or Excel file, where the host makes them;
 *  - `vault_propose`: a change that waits for the owner, offered to a conversation, where `vault_edit` writes;
 *  - `tasks_list` — the task index (offered to MCP clients here; the
 *    assistant attaches it itself).
 *
 * Every call carries what it may do (`VaultCallOptions`): the vaults in
 * scope, the write rule, the per-vault write grant, the tools left out,
 * and whether the app's own folders are off limits. All file access goes
 * through the host's `ToolVault`, so its vault-escape guard applies.
 */
import type { ToolSpec } from '../llm';
import { cancelledError, isAbortError, isSignalAborted } from '../abort';
import { companionSignature } from '../review';
import type { DrawingEngine, TaskQueryProvider } from '../plugin-api';
import { runTasksList } from '../tasks-list-tool';
import { gatedTasks, heldTask } from './tasks-gate';
import { isPdfPath } from '../pdf-text';
import { DEFAULT_CHATS_DIR } from '../structural-folders';
import {
  READ_TOOLS,
  TASKS_LIST,
  UNTAGGED_READ_TOOLS,
  forChats,
  forOffice,
  forPdf,
  VAULT_EDIT,
  VAULT_LIST,
  VAULT_READ,
  VAULT_WRITE,
  WRITE_TOOLS,
} from './defs';
import { editToolsFor, VAULT_PROPOSE } from './edit-defs';
import { COMMENT_WRITE_TOOLS, forDocuments, VAULT_COMMENT_ADD, VAULT_COMMENT_REPLY, VAULT_COMMENT_RESOLVE, VAULT_COMMENTS } from './comment-defs';
import { commentTool } from './comment-store';
import { DRAWING_TOOLS, DRAWING_WRITE_TOOLS, VAULT_DRAWING, VAULT_DRAWING_CHANGE } from './drawing-defs';
import { vaultDrawing, vaultDrawingChange, vaultDrawingCreate } from './drawings';
import { drawingFormat } from '../drawing/drawing-file';
import type { CommentCall } from './comments';
import { VAULT_CALENDAR_FILE, vaultCalendarFile } from './calendar-file';
import { forChanged } from './changed-since';
import { atDayNote, withDayNotes } from './day-notes';
import { vaultList } from './list';
import { vaultRead } from './read';
import { travelTest } from './move-travel';
import { nobodyToAsk } from './foreign';
import { raceSignal } from './write-context';
import { ToolScope } from './scope';
import { vaultSearch } from './search';
import {
  fail,
  failBy,
  McpToolDef,
  McpToolResult,
  ok,
  VaultCallOptions,
  VaultToolDeps,
  VaultWriteRule,
} from './types';
import { MAKE_OFFICE_TOOLS } from './make-office-defs';
import { makeExcel, makeWord } from './make-office';
import { notAsText, officeMaker, officePort } from './read-office';
import { pdfPort } from './read-pdf';
import { lookPort, VAULT_LOOK, vaultLook } from './look';
import { ERRAND_WRITE, errandWrite, IN_AN_ERRAND } from './errand';
import { vaultDelete, vaultMove } from './move';
import { checkMove, type MoveCheck } from './move-check';
import { patternFolders } from './acts-later';
import { filingFolders, filingState, filingUnsaved, type FilingContext } from './filing';
import type { FilingFolder, FilingPlace, FilingState } from '../plugin-api/note-filing';
import { insertPicture, type PictureInsert, VAULT_INSERT_PICTURE } from './insert-picture';
import { vaultEdit, vaultPropose, vaultWrite, type WriteContext } from './write';

export type {
  ApproveAction,
  ConfirmWrite,
  McpTextContent,
  McpToolDef,
  McpToolResult,
  VaultCallOptions,
  VaultToolDeps,
  VaultWriteRule,
} from './types';

/** A result with the vault the call worked in and the read point's word on what it let through: something of a *Private* folder, or text from others (`McpToolResult`). */
function bound(result: McpToolResult, scope: ToolScope): McpToolResult {
  const told = { ...result, ...(scope.readForeign.length === 0 ? {} : { foreign: scope.readForeign }), ...(scope.workedIn === null ? {} : { vault: scope.workedIn }) };
  return scope.readPrivate ? { ...told, private: true } : told;
}

/** Every name the vault set uses, offered to a caller or not: no plugin's tool may take one of them. */
export const VAULT_TOOL_NAMES: ReadonlySet<string> = new Set([...READ_TOOLS, VAULT_LOOK, ...COMMENT_WRITE_TOOLS, ...WRITE_TOOLS, ...DRAWING_TOOLS, VAULT_CALENDAR_FILE, ...MAKE_OFFICE_TOOLS, VAULT_PROPOSE, VAULT_INSERT_PICTURE, ERRAND_WRITE, TASKS_LIST].map((tool) => tool.name));

/** The tools that read and write a file as text. */
const TEXT_TOOLS: ReadonlySet<string> = new Set(['vault_read', 'vault_edit', 'vault_write', 'vault_propose']);

/** The tools that change something in a vault. */
export const CHANGING_TOOL_NAMES: ReadonlySet<string> = new Set([...COMMENT_WRITE_TOOLS, ...WRITE_TOOLS, ...DRAWING_WRITE_TOOLS, VAULT_CALENDAR_FILE, ...MAKE_OFFICE_TOOLS, VAULT_PROPOSE, VAULT_INSERT_PICTURE, ERRAND_WRITE].map((tool) => tool.name));

export class VaultTools {
  constructor(private readonly deps: VaultToolDeps) {}

  private engine(): DrawingEngine | null {
    return this.deps.drawings?.() ?? null;
  }

  /** The write rule of a call that names none: an MCP client follows `mcp.yolo`. */
  private rule(options: VaultCallOptions | undefined): VaultWriteRule {
    return options?.write ?? (this.deps.getConfig().mcp.yolo ? 'auto' : 'confirm');
  }

  /**
   * The tools a caller is offered: the changing tools only when the
   * caller may write at all. A call that carries files of its own (the
   * assistant's attached note) always gets the tools to read and change
   * a single file — and nothing else when no vault is in its scope.
   */
  list(options?: VaultCallOptions, include: { tasks: boolean } = { tasks: true }): McpToolDef[] {
    const scope = new ToolScope(this.deps.vault, options ?? {});
    const ownFiles = scope.files.length > 0;
    // Without the draw.io editor a changed drawing would keep its old picture (ADR-0184). An attached drawing may be changed also with writing off.
    const ownDrawing = this.engine() !== null && scope.files.some(({ path }) => drawingFormat(path) !== null) ? [VAULT_DRAWING, VAULT_DRAWING_CHANGE] : [];
    const errand = options?.errand === undefined ? [] : [ERRAND_WRITE];
    if (scope.inScope.length === 0 && ownFiles) {
      // Only pictures show a scanned PDF.
      const look = scope.files.some(({ path }) => isPdfPath(path)) && lookPort(this.deps, options?.look) !== null ? [VAULT_LOOK] : [];
      return [this.told(VAULT_READ), ...look, ...errand, ...editToolsFor([VAULT_EDIT, VAULT_WRITE], options), ...ownDrawing, VAULT_COMMENTS, VAULT_COMMENT_ADD, VAULT_COMMENT_REPLY, VAULT_COMMENT_RESOLVE].filter(
        (tool) => this.allows(tool.name, options),
      );
    }
    const writing =
      this.rule(options) !== 'off' ? WRITE_TOOLS : ownFiles ? [VAULT_EDIT, VAULT_WRITE] : [];
    return [
      ...(this.deps.getSearchProvider === undefined ? UNTAGGED_READ_TOOLS : READ_TOOLS),
      ...(lookPort(this.deps, options?.look) === null ? [] : [VAULT_LOOK]),
      ...COMMENT_WRITE_TOOLS,
      ...errand,
      ...editToolsFor(writing, options),
      ...(writing === WRITE_TOOLS ? [VAULT_CALENDAR_FILE] : []),
      ...(writing === WRITE_TOOLS && this.inserts(options) !== null ? [VAULT_INSERT_PICTURE] : []),
      ...(writing === WRITE_TOOLS && officeMaker(this.deps) !== null ? MAKE_OFFICE_TOOLS : []),
      ...(this.engine() === null ? [] : writing === WRITE_TOOLS ? DRAWING_TOOLS : ownDrawing.length > 0 ? ownDrawing : [VAULT_DRAWING]),
      ...(include.tasks ? [TASKS_LIST] : []),
    ]
      .filter((tool) => this.allows(tool.name, options))
      .map((tool) => this.told(tool))
      .map((tool) => (scope.chatsVault === null ? tool : forChats(tool)))
      .map((tool) => withDayNotes(tool, this.deps.dayNotes, scope));
  }

  /** A tool with what it does besides on this host. */
  private told(tool: McpToolDef): McpToolDef {
    const dated = tool === VAULT_LIST && this.deps.vault.listMarkdownStats !== undefined ? forChanged(tool) : tool;
    const pdf = pdfPort(this.deps) === null ? dated : forPdf(dated);
    const read = officePort(this.deps) === null ? pdf : forOffice(pdf);
    return this.deps.documents === undefined ? read : forDocuments(read);
  }

  /** The way of a picture of the web into a note; null where the call does not write at once or this host keeps no pictures. */
  private inserts(options: VaultCallOptions | undefined): PictureInsert | null {
    return options?.insert === undefined || options.steps === undefined || this.deps.vault.saveAsset === undefined ? null : options.insert;
  }

  private allows(name: string, options: VaultCallOptions | undefined): boolean {
    return options?.exclude?.includes(name) !== true && (options?.errand === undefined || IN_AN_ERRAND.has(name));
  }

  /**
   * req-817: whether a call reaches anything — a vault in scope (the chip's, or one the right of Pia's access
   * names, decision 4) or a file of its own. A call that reaches nothing is offered no vault tool.
   */
  reaches(options?: VaultCallOptions): boolean {
    const scope = new ToolScope(this.deps.vault, options ?? {});
    return scope.inScope.length > 0 || scope.files.length > 0;
  }

  /**
   * The same tools as canonical `ToolSpec`s (ADR-0047) for the
   * assistant's tool loop — without `tasks_list`, which the assistant
   * attaches itself under its own group switch.
   */
  toolSpecs(options?: VaultCallOptions): ToolSpec[] {
    return this.list(options, { tasks: false }).map((def) => ({
      name: def.name,
      description: def.description,
      parameters: def.inputSchema,
      ...(CHANGING_TOOL_NAMES.has(def.name) ? {} : { again: true as const }),
    }));
  }

  /**
   * req-812: whether `vault_move` with these arguments would run under `options` — the file is there, the
   * target free, the scope, the grant, the gate of Pia's access, the app's folders and the read-only paths
   * allow it. Moves nothing and asks nobody: Pia's *Rename note* card is drawn and confirmed on it.
   */
  checkMove(args: Readonly<Record<string, unknown>>, options: VaultCallOptions): Promise<MoveCheck> {
    return checkMove(this.writeContext(options), { ...args });
  }

  /** The folders a call with `options` may write a new note into (`ctx.vault.filing`). */
  filingFolders(options: VaultCallOptions): Promise<FilingFolder[]> {
    return filingFolders(this.filing(options));
  }

  /** What stands where a call with `options` would file a note. */
  filingState(place: FilingPlace, options: VaultCallOptions): Promise<FilingState> {
    return filingState(this.filing(options), place);
  }

  /** Whether the note's open tab holds typing that is not saved. */
  filingUnsaved(place: FilingPlace): Promise<boolean> {
    return filingUnsaved(this.deps, place);
  }

  private filing(options: VaultCallOptions): FilingContext {
    return { vault: this.deps.vault, scope: this.writeContext(options).scope, patterns: patternFolders(this.deps) };
  }

  /**
   * Asks the owner for an action of a tool outside this set, in a conversation that read text from others (ADR-0152).
   * Null: he agreed; else the refusal the model reads.
   */
  askForeign(action: { readonly tool: string; readonly args: Record<string, unknown> }, sources: readonly string[], signal?: AbortSignal): Promise<string | null> {
    return this.askOutside(action, sources, signal);
  }

  /** The same for a call he is asked about whatever was read; `sources` may be empty. */
  async askOutside(action: { readonly tool: string; readonly args: Record<string, unknown> }, sources: readonly string[], signal?: AbortSignal): Promise<string | null> {
    if (this.deps.mayAsk?.() === false) {
      return sources.length > 0 ? nobodyToAsk(sources) : 'Error: the user has to agree to this call, and nobody can be asked here. Nothing was changed. Tell the user what you would have done.';
    }
    const agreed = await raceSignal(this.deps.approve({ ...action, ...(sources.length === 0 ? {} : { foreign: sources }), outside: true }, signal), signal);
    return agreed ? null : 'Error: the user declined this call, so nothing was changed. Do not try again unless they ask.';
  }

  /** A call's write context: whether a change is allowed is decided per file, where it is made — a file the call carries in its own scope is never refused. */
  private writeContext(options: VaultCallOptions | undefined): WriteContext {
    return {
      deps: this.deps,
      scope: new ToolScope(this.deps.vault, options ?? {}, this.deps.closedToTools),
      mayTravel: travelTest(this.deps.vault, options ?? {}, this.deps.closedToTools),
      rule: this.rule(options),
      origin: options?.origin ?? 'mcp',
      author: options?.author ?? options?.suggest?.author ?? (options?.origin === 'assistant' ? companionSignature(undefined) : 'MCP client'),
      ...(options?.onChange !== undefined ? { onChange: options.onChange } : {}),
      ...(options?.signal !== undefined ? { signal: options.signal } : {}),
      ...(options?.grant !== undefined ? { grant: options.grant } : {}),
      ...(options?.suggest !== undefined ? { suggest: options.suggest } : {}),
      ...(options?.steps !== undefined ? { steps: options.steps } : {}),
      ...(options?.given !== undefined ? { given: options.given } : {}),
      ...(options?.errand !== undefined ? { errand: options.errand } : {}),
    };
  }

  /**
   * `tasks_list` under the gate (H1 of review round 3): a task of a folder the call's access does not release, or of a
   * note the call holds back by its name, is not listed — for every caller, a program on the MCP server included.
   * Review round 4: by the one rule the Assistant's own `tasks_list` uses too ({@link heldTask}).
   */
  private async tasksList(scope: ToolScope, args: Record<string, unknown>, options: VaultCallOptions | undefined): Promise<McpToolResult> {
    const index = this.deps.getTaskProvider();
    if (index === null) {
      return fail('Error: tasks are unavailable — the Tasks plugin is switched off.');
    }
    const chatsDirOf = (vaultId: string): string => scope.vaults().find((vault) => vault.id === vaultId)?.chatsDir ?? DEFAULT_CHATS_DIR;
    const vaultIds = (): string[] => scope.inScope.map((vault) => vault.id);
    const gated = gatedTasks(index, async () => options?.access, vaultIds, heldTask({ ...(options ?? {}), chatsDirOf }));
    const shown: TaskQueryProvider = {
      query: async (opts) => {
        const records = await gated.query(opts);
        records.forEach((record) => scope.disclose(record.vaultId, record.path));
        return records;
      },
      setDone: (task, done) => gated.setDone(task, done),
      whenIndexed: async (vaultId) => (await gated.whenIndexed?.(vaultId)) ?? [],
      unread: async (vaultId) => (await gated.unread?.(vaultId)) ?? [],
    };
    const vaultName = (id: string): string => scope.vaults().find((vault) => vault.id === id)?.name ?? id;
    return ok(await runTasksList(shown, args, { signal: options?.signal, vaultName }));
  }

  /** Runs one tool by name. A failed call comes back as `isError` text the model can act on. */
  async call(
    name: string,
    args: Record<string, unknown>,
    options?: VaultCallOptions,
  ): Promise<McpToolResult> {
    // An ask that was cancelled before this call ran never starts it:
    // rejecting (not `Error:` text) so the loop lets the cancel through.
    if (isSignalAborted(options?.signal)) {
      throw cancelledError();
    }
    if (!this.allows(name, options)) {
      return fail(`Error: there is no tool "${name}".`);
    }
    if (CHANGING_TOOL_NAMES.has(name) && this.deps.closing?.() === true) {
      return fail('Error: Drey is closing, so nothing is changed any more.');
    }
    const { deps } = this;
    const write = this.writeContext(options);
    const { scope } = write;
    const comments: CommentCall = {
      deps,
      scope,
      author: write.author,
      ...(options?.grant !== undefined ? { grant: options.grant } : {}),
      ...(write.signal !== undefined ? { signal: write.signal } : {}),
      origin: write.origin,
    };
    try {
      return bound(await atDayNote(deps, scope, { name, args }, (placed) => this.run(name, placed, { write, comments, options })), scope);
    } catch (err) {
      // A cancellation is the user's, not the model's, and must not
      // become an `Error:` result that keeps the loop running.
      if (isAbortError(err) || isSignalAborted(options?.signal)) {
        throw err;
      }
      return failBy(err, `Error: ${name} failed — ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** The drawing tools, and what the Assistant does with a drawing through the others; null: neither. */
  private async drawing(name: string, args: Record<string, unknown>, write: WriteContext): Promise<McpToolResult | null> {
    const engine = this.engine();
    if (engine === null) {
      return null;
    }
    switch (name) {
      case 'vault_drawing':
        return vaultDrawing(write, args);
      case 'vault_drawing_change':
        return vaultDrawingChange(write, args, engine);
      case 'vault_drawing_create':
        return vaultDrawingCreate(write, args, engine);
      default:
        break;
    }
    // A program from outside edits the file as it did; the Assistant never writes draw.io XML.
    if (write.origin !== 'assistant' || !TEXT_TOOLS.has(name)) {
      return null;
    }
    // The place the tool would come to, not the spelling; Windows drops dots and spaces at the end of a name.
    const at = write.scope.locate(args['path'], args['vault']);
    if ('error' in at || drawingFormat(at.path.replace(/[. ]+$/, '')) === null) {
      return null;
    }
    if (name === 'vault_read') {
      return vaultDrawing(write, args);
    }
    return fail('Error: a draw.io drawing is not written as text, so nothing was changed. Change it with vault_drawing_change, or make a new one with vault_drawing_create.');
  }

  /** A text tool that would write into a Word or Excel file. */
  private officeAsText(name: string, args: Record<string, unknown>, scope: ToolScope): McpToolResult | null {
    const at = TEXT_TOOLS.has(name) && name !== 'vault_read' ? scope.locate(args['path'], args['vault']) : null;
    return at === null || 'error' in at ? null : notAsText(at.path, officeMaker(this.deps));
  }

  private async run(name: string, args: Record<string, unknown>, call: { write: WriteContext; comments: CommentCall; options: VaultCallOptions | undefined }): Promise<McpToolResult> {
    const { deps } = this;
    const { write, comments, options } = call;
    const { scope } = write;
    const drawn = await this.drawing(name, args, write);
    if (drawn !== null) {
      return drawn;
    }
    const office = this.officeAsText(name, args, scope);
    if (office !== null) {
      return office;
    }
    switch (name) {
      case 'vault_list':
        return await vaultList(deps.vault, scope, args);
      case 'vault_search':
        return await vaultSearch(deps, scope, args, write.signal);
      case 'vault_read':
        return await vaultRead(deps, scope, args, { ...(options?.resultChars === undefined ? {} : { resultChars: options.resultChars }), ...(options?.errandNames === undefined ? {} : { errandNames: options.errandNames }), ...(write.given === undefined ? {} : { given: write.given }), ...(write.signal === undefined ? {} : { signal: write.signal }) });
      case 'errand_write':
        return await errandWrite(write, args);
      case 'vault_look': {
        const port = lookPort(deps, options?.look);
        return port === null ? fail('Error: there is no tool "vault_look".') : await vaultLook(port, scope, args, write.signal);
      }
      case 'vault_edit':
        return await vaultEdit(write, args);
      case 'vault_propose':
        return await vaultPropose(write, args);
      case 'vault_insert_picture': {
        const port = this.inserts(options);
        return port === null ? fail('Error: there is no tool "vault_insert_picture".') : await insertPicture(write, port, args);
      }
      case 'vault_calendar_file':
        return await vaultCalendarFile(write, args);
      case 'vault_write':
        return await vaultWrite(write, args);
      case 'vault_word_create':
      case 'vault_excel_create': {
        const maker = officeMaker(deps);
        return maker === null ? fail(`Error: there is no tool "${name}".`) : await (name === 'vault_word_create' ? makeWord : makeExcel)(write, maker, args);
      }
      case 'vault_move':
        return await vaultMove(write, args);
      case 'vault_delete':
        return await vaultDelete(write, args);
      case 'tasks_list':
        return await this.tasksList(scope, args, options);
      default:
        return (await commentTool(name, comments, args)) ?? fail(`Error: there is no tool "${name}".`);
    }
  }
}
