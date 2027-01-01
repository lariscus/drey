/**
 * The builders behind a plugin's `MainPluginContext` (ADR-0044), one per
 * SDK namespace that is more than a pass-through: `ctx.vault` and
 * `ctx.llm`. Each takes only what it uses, so it can be built and tested
 * without a `PluginHost`. The namespaces that are a view on the host's own
 * registries (`app`, `save`, `search`, `tasks`, `ipc`, `config`) stay in
 * `PluginHost.buildContext`.
 */
import { AsyncResource } from 'node:async_hooks';
import type { MainChatOptions, MainPluginContext, MarkdownListOptions, Unsubscribe, VaultChangeEvent } from '../../shared/plugin-api';
import { canCarryReview, companionSignature, countThreadsAwaiting, MrsfSidecar, waitingProposals } from '../../shared/review';
import { NoteSweeper } from '../note-sweeper';
import { DEFAULT_MAX_OUTPUT_TOKENS, knownContextWindow } from '../../shared/app-config';
import { activeLlm, type ActiveLlm } from '../../shared/config/plugin-model';
import type { ChatAttachment, ContextRoom } from '../../shared/llm';
import { readSingleLinkBytes } from '../../packages/workspace/src/deny/single-link-read';
import { PICTURE_MAX_BYTES, PICTURES_AT_ONCE, type PictureMaker } from '../../shared/pictures';
import { i18n } from '../../shared/i18n';
import { perfTrace } from '../perf-trace';
import { entryExistsIn, guardInsideOnly, landingRefusal, linkedIn } from '../mcp';
import type { PluginHostDeps } from './plugin-host';
import type { ManagedVaults } from './managed-vaults';
import { callTools, NO_COMPANION, type CompanionGuard } from './call-tools';
import { judgeRead } from './judge-read';
import { closedRefusal, landingOf, nobodyToAsk } from '../../shared/vault-tools';
import { rewriteFile } from './rewrite-file';

export { assistantVaultOptions, runVaultToolResult, type CompanionGuard } from './call-tools';

/** The notes below `under` that git does not ignore; the unread folders there, and one above it, go to `gaps`. */
async function searchableList(vaults: Pick<PluginHostDeps['vaultManager'], 'searchableNotes'>, { vaultId, under, gaps }: MarkdownListOptions): Promise<readonly string[]> {
  const listing = await vaults.searchableNotes(vaultId);
  const isBelow = (path: string): boolean => under === undefined || path.startsWith(`${under}/`);
  const unread = listing.unread.filter((folder) => isBelow(folder) || folder === under || under?.startsWith(`${folder}/`) === true);
  gaps?.({ unread, ignoresSome: listing.ignoresSome, isIgnored: listing.isIgnored });
  return listing.paths.filter(isBelow);
}

/** Why a plugin closes `path` to a model's write, as {@link landingRefusal} words a reason (no `Error:`, no full stop); null: none does. */
function modelWriteClosed(deps: Pick<PluginHostDeps, 'vaultManager' | 'documentRoutes'>): (path: string, vaultId: string) => Promise<string | null> {
  const { vaultManager, documentRoutes } = deps;
  const vault = {
    // Also those of a project left while the plugin's turn still runs (ADR-0149).
    listVaults: () => vaultManager.listAllVaults(),
    realPath: (rel: string, id: string) => vaultManager.realPath(rel, id),
    entryExists: (rel: string, id: string) => entryExistsIn(vaultManager, rel, id),
  };
  return async (path, vaultId) => {
    const refused = await closedRefusal(vault, (id, at, absolute) => documentRoutes.closedToTools(id, at, absolute), vaultId, path);
    return refused === null ? null : refused.replace(/^Error: |\.$/g, '');
  };
}

/** `ctx.vault`: file IO in the vaults, with the plugin's id as the history origin. */
export function buildVaultContext(
  pluginId: string,
  deps: Pick<PluginHostDeps, 'vaultManager' | 'vaultAnnouncer' | 'confirmWrite' | 'managedVaults' | 'registerVaultAt' | 'documentRoutes' | 'peekOpenDoc' | 'applyOpenDoc' | 'unsavedOpenDocs' | 'newWorkspacesIn' | 'prepareNewWorkspaces' | 'noteHistoryPlace' | 'registeredWorkspaces' | 'ensureDailyNote' | 'dailyNotePlace' | 'addDayEntry' | 'moveNote' | 'noteFiling' | 'readPoint' | 'judgeChat'>,
  manifestName: string,
  onChanged: (cb: (event: VaultChangeEvent) => void) => Unsubscribe,
  sweeper: NoteSweeper = new NoteSweeper(deps.vaultManager),
): MainPluginContext['vault'] {
  const { vaultManager, managedVaults } = deps;
  const closedTo = modelWriteClosed(deps);
  /** A model's write (`insideOnly`): inside the vault (D-274) and into nothing a plugin closes to tools (SDK 1.222). */
  const guardModelWrite = async (p: string, opts: { readonly insideOnly?: boolean; readonly vaultId: string }): Promise<void> => {
    await guardInsideOnly(vaultManager, p, opts);
    const closed = opts.insideOnly === true ? await closedTo(p, opts.vaultId) : null;
    if (closed !== null) {
      throw new Error(closed);
    }
  };
  return {
    listVaults: () => Promise.resolve(vaultManager.listVaults()),
    listAllVaults: () => Promise.resolve(vaultManager.listAllVaults()),
    listWorkspaces: () => Promise.resolve(deps.registeredWorkspaces?.() ?? vaultManager.listWorkspaces()),
    newWorkspacesIn: () => Promise.resolve(deps.newWorkspacesIn?.() ?? null),
    onNewWorkspaceFolder: (prepare) => deps.prepareNewWorkspaces?.(prepare) ?? (() => undefined),
    historyPlace: () => Promise.resolve(deps.noteHistoryPlace?.() ?? null),
    moveNote: (input) => deps.moveNote?.(input) ?? Promise.resolve({ ok: false as const, error: 'this app cannot move a note' }),
    ...(deps.noteFiling === undefined ? {} : { filing: deps.noteFiling }),
    read: (p, opts) =>
      perfTrace.trace(`plugin:${pluginId}`, 'vault.read', () => vaultManager.readFile(p, opts?.vaultId)).then((f) => f.content),
    // A write the tree/index/open tabs must see NOW (chat notes, a
    // plugin-generated note): same round an MCP write runs — per-file
    // index events + one scoped `vault:changed` push. With
    // the watcher off nothing else would fire for it.
    writeAnnounced: async (p, content, opts) => {
      const vaultId = vaultManager.resolveVaultId(opts?.vaultId);
      await guardModelWrite(p, { ...opts, vaultId });
      const modifiedMs = await vaultManager.writeFile(p, content, vaultId, { origin: pluginId });
      deps.vaultAnnouncer()?.announceExternal({ vaultId, changedPaths: [p], deletedPaths: [] });
      return modifiedMs;
    },
    rewrite: async (p, change, opts) => {
      const vaultId = vaultManager.resolveVaultId(opts?.vaultId);
      await guardModelWrite(p, { ...opts, vaultId });
      const result = await rewriteFile(vaultManager, { path: p, vaultId, origin: pluginId }, change);
      if (result.kind === 'written') {
        deps.vaultAnnouncer()?.announceExternal({ vaultId, changedPaths: [p], deletedPaths: [] });
      }
      return result;
    },
    // The app's own delete path (recycle bin first, milestone 52) plus
    // the same announcement round — a plugin delete looks exactly like
    // a Files-panel delete to tree and indexes.
    delete: async (p, opts) => {
      const vaultId = vaultManager.resolveVaultId(opts?.vaultId);
      await guardModelWrite(p, { ...opts, vaultId });
      const { trashed } = await vaultManager.deleteEntry(p, vaultId, { binOnly: opts?.binOnly });
      if (!trashed && opts?.binOnly === true) {
        return false; // still there
      }
      deps.vaultAnnouncer()?.announceExternal({
        vaultId,
        changedPaths: [],
        deletedPaths: [p],
      });
      return trashed;
    },
    keepVersion: (p, opts) => vaultManager.keepVersion(p, vaultManager.resolveVaultId(opts?.vaultId)),
    // SDK 1.173 (D-274): where a model's write would land, judged before the owner sees it.
    landingRefusal: async (p, opts) => {
      const vaultId = vaultManager.resolveVaultId(opts?.vaultId);
      return (await landingRefusal(vaultManager, p, vaultId)) ?? (await closedTo(p, vaultId));
    },
    landingOf: (p, opts) => landingOf({ realPath: (rel, id) => vaultManager.realPath(rel, id), entryExists: (rel, id) => entryExistsIn(vaultManager, rel, id), linked: (rel, id) => linkedIn(vaultManager, rel, id) }, vaultManager.resolveVaultId(opts?.vaultId), p),
    // SDK 1.189 (ADR-0141): the read point's verdict on one file, judged where it really lies; never rejects.
    access: async (mayReadPrivate) => deps.readPoint.access(mayReadPrivate === true),
    folderAccess: async (reader) => deps.readPoint.folders(reader),
    judgeRead: (p, opts) => judgeRead(deps, p, opts),
    // SDK 1.93 (req-550): whether a note is open and holds unsaved changes — the editor answers, main keeps no buffer.
    openTab: async (p, opts) => {
      const buffer = (await deps.peekOpenDoc?.(vaultManager.resolveVaultId(opts?.vaultId), p)) ?? null;
      return buffer === null ? null : { content: buffer.content, dirty: buffer.dirty };
    },
    // SDK 1.207: the open tab is where an open note is changed (`write-commit.ts` does the same for the tools).
    writeOpenTab: async (p, change, opts) =>
      (await deps.applyOpenDoc?.(vaultManager.resolveVaultId(opts?.vaultId), p, change, pluginId)) ?? 'refused',
    // SDK 1.196: no editor, or one that did not answer, is null, never an empty list.
    unsavedTabs: async () => (await deps.unsavedOpenDocs?.())?.map(({ vaultId, path }) => ({ vaultId, path })) ?? null,
    // SDK 1.115 (req-680): the base's one daily-note creation path, no tab opened.
    ensureDailyNote: (date) =>
      deps.ensureDailyNote?.(date) ?? Promise.reject(new Error('Daily notes are not available.')),
    dailyNotePlace: async (date) => {
      if (deps.dailyNotePlace === undefined) {
        throw new Error('Daily notes are not available.');
      }
      return deps.dailyNotePlace(date);
    },
    addDayEntry: (text) => deps.addDayEntry?.(text) ?? Promise.reject(new Error('Daily notes are not available.')),
    // SDK 1.191: `mode: 'create'` and `vaultId` name a new file and its vault in the dialog.
    confirmWrite: ({ mode, vaultId, ...request }, signal) => {
      const vault = vaultId === undefined ? undefined : vaultManager.listVaults().find((entry) => entry.id === vaultId);
      const where = vaultId === undefined ? {} : { vaultId, vaultName: vault?.name ?? vaultId };
      return deps.confirmWrite?.({ ...request, mode: mode ?? 'overwrite', origin: 'assistant', ...where }, signal) ?? Promise.resolve(false);
    },
    // A plugin rewrote the working tree itself (a git checkout / pull):
    // the same round the watcher would run, scoped when paths are known.
    announceChanges: (changes) => {
      const changedPaths = changes.changedPaths ?? [];
      const deletedPaths = changes.deletedPaths ?? [];
      const moved = changes.movedPaths ?? [];
      if (changedPaths.length === 0 && deletedPaths.length === 0) {
        const announcer = deps.vaultAnnouncer();
        if (moved.length > 0) {
          announcer?.announceFullRefresh(changes.vaultId, false, moved);
        } else {
          announcer?.announceFullRefresh(changes.vaultId);
        }
        return;
      }
      const isNote = (p: string): boolean => p.toLowerCase().endsWith('.md');
      deps.vaultAnnouncer()?.announceExternal({
        vaultId: changes.vaultId,
        changedPaths: changedPaths.filter(isNote),
        deletedPaths: deletedPaths.filter(isNote),
        otherPaths: [...changedPaths, ...deletedPaths].filter((p) => !isNote(p)),
        ...(moved.length > 0 ? { moved } : {}),
      });
    },
    // SDK 1.176 (D-308): files outside every vault; only open external tabs follow.
    announceFileChanges: (changes) =>
      deps.vaultAnnouncer()?.announceOutsideVaults({ changedPaths: changes.changedPaths, deletedPaths: changes.deletedPaths ?? [] }),
    saveAsset: (bytes, ext, noteRelPath, opts) =>
      vaultManager.saveAsset(bytes, ext, noteRelPath, opts?.vaultId, opts?.name),
    list: (opts) => perfTrace.trace(`plugin:${pluginId}`, 'vault.list', () => vaultManager.listFiles(opts?.vaultId)),
    listMarkdownFiles: (opts) =>
      perfTrace.trace(`plugin:${pluginId}`, 'vault.listMarkdownFiles', async () =>
        opts?.searchable === true ? searchableList(vaultManager, opts) : vaultManager.listMarkdownFiles(opts?.vaultId, opts?.under),
      ),
    // SDK 1.135 (D-161): one shared index round per vault and tick.
    sweepNotes: (request) => perfTrace.trace(`plugin:${pluginId}`, 'vault.sweepNotes', () => sweeper.sweep(request)),
    // req-654a (SDK 1.105), req-663: the open threads of a note's review sidecar that wait on the assistant
    // (the last message is not its own), read by the base.
    openCommentCount: async (p, opts) => {
      if (!canCarryReview(p)) {
        return 0;
      }
      const text = await vaultManager.readReviewSidecar(p, opts?.vaultId).catch(() => null);
      if (text === null) {
        return 0;
      }
      const read = MrsfSidecar.parse(text);
      return read.ok ? countThreadsAwaiting(read.sidecar.comments(), companionSignature(i18n.names()['pia'])) : 0;
    },
    waitingProposals: async (p, { vaultId, text }) =>
      canCarryReview(p) ? waitingProposals(await vaultManager.readReviewSidecar(p, vaultId).catch(() => null), text.replace(/\r\n/g, '\n')) : null,
    resolveAssetPath: (p, opts) => vaultManager.resolveAssetPath(p, opts?.vaultId),
    onChanged,
    // The plugin-managed flag (SDK 1.32): the label is the manifest name,
    // one claim per plugin, `null` clears — the claim follows detection.
    markManaged: (vaultId) => {
      if (vaultId === null) {
        managedVaults.clearPlugin(pluginId);
        return;
      }
      managedVaults.mark(pluginId, vaultId, manifestName);
    },
    managedBy: (vaultId) => managedVaults.managedBy(vaultId),
    // One-click vault registration (SDK 1.33, T-0045): the composed
    // round — register + watcher sync + full refresh — lives in the dep.
    register: (path) => deps.registerVaultAt(path),
    // Documents this plugin writes through its own engine (SDK 1.44, E14-4c).
    routeDocuments: (route) => {
      deps.documentRoutes.set(pluginId, manifestName, route);
      return () => deps.documentRoutes.clearRoute(pluginId, route);
    },
  };
}


/** The model's context window for the call's tool loop, where it is known. */
function loopRoom(llm: ActiveLlm, options: MainChatOptions | undefined): { readonly room?: ContextRoom } {
  const contextTokens = knownContextWindow(llm, options?.model?.trim() || llm.model);
  return contextTokens === null ? {} : { room: { contextTokens, replyTokens: options?.maxOutputTokens ?? llm.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS, pictures: options?.attachments?.length ?? 0 } };
}

/** What `make` makes for `model`; null when it sees no pictures. */
async function shownTo<T>(deps: Pick<PluginHostDeps, 'pictures' | 'readPoint'>, model: string | undefined, signal: AbortSignal, make: (maker: PictureMaker) => Promise<T>): Promise<T | null> {
  const { pictures } = deps;
  if (pictures === undefined) {
    return null;
  }
  const route = deps.readPoint.route(model);
  const sight = await pictures.sight(model, { signal, beforeRound: () => route.check() });
  if (sight.kind === 'unknown') {
    throw new Error(sight.reason);
  }
  return sight.kind === 'blind' ? null : make(pictures.maker);
}

/** The file's bytes when its turn has come: null for one that is too large, none for one that cannot be read. */
const bytesOf = (file: string) => (): Promise<Uint8Array | null> => readSingleLinkBytes(file, PICTURE_MAX_BYTES).catch(() => new Uint8Array());

/** The files as they go to a model. */
async function picturesOf(maker: PictureMaker, files: readonly string[], signal: AbortSignal): Promise<readonly (ChatAttachment | null)[]> {
  const made = await Promise.all(files.map((file) => maker.picture(bytesOf(file), signal)));
  return made.map((one) => (one.kind === 'made' ? one.picture.attachment : null));
}

/** The first pages of a PDF as they go to a model. */
async function pagesOf(maker: PictureMaker, file: string, count: number, signal: AbortSignal): Promise<readonly ChatAttachment[]> {
  const made = await maker.pages(bytesOf(file), { from: 1, count: Math.min(PICTURES_AT_ONCE, count) }, signal);
  return made.kind === 'made' ? made.pictures.map(({ attachment }) => attachment) : [];
}

/** The PDF as the file it is, for a model that takes one; none where it is too large or cannot be read. */
async function wholePdf(file: string): Promise<readonly ChatAttachment[]> {
  const bytes = await bytesOf(file)();
  return bytes === null || bytes.length === 0 ? [] : [{ kind: 'pdf', mediaType: 'application/pdf', base64: Buffer.from(bytes).toString('base64') }];
}

/** `ctx.llm`: the provider router, with the tool sets a call opts into merged in. */
export function buildLlmContext(
  deps: Pick<
    PluginHostDeps,
    | 'appConfig'
    | 'turnProfiles'
    | 'llm'
    | 'llmTasks'
    | 'vaultManager'
    | 'vaultTools'
    | 'assistantToolbox'
    | 'repoTools'
    | 'readPoint'
    | 'conversationTools'
    | 'abilities'
    | 'turnProject'
    | 'guides'
    | 'pictures'
    | 'log'
  >,
  companion: CompanionGuard = NO_COMPANION,
  closing: () => boolean = () => false,
): MainPluginContext['llm'] {
  const { appConfig, llm, llmTasks } = deps;
  return {
    enabled: () => appConfig.get().llm.enabled,
    chat: (messages, options) =>
      llmTasks.run(options?.taskId, (signal) => {
        // M3 (ADR-0141): the reader is decided now and the request stays on the connection it was judged on.
        const route = deps.readPoint.route(options?.model);
        const tools = callTools(deps, options, { signal, companion, reader: route, closing });
        route.check();
        return llm.chat([...messages], {
          temperature: options?.temperature,
          // req-698 (SDK 1.127): a review pass on another model of the active provider.
          ...(options?.model !== undefined && options.model.trim() !== '' ? { model: options.model.trim() } : {}),
          ...(options?.onDelta !== undefined ? { onDelta: options.onDelta } : {}),
          ...(options?.onReasoning !== undefined ? { onReasoning: options.onReasoning } : {}),
          ...(options?.sessionRef !== undefined ? { sessionRef: options.sessionRef } : {}),
          ...(options?.attachments !== undefined ? { attachments: [...options.attachments] } : {}),
          ...(tools.run === null
            ? {}
            : {
                // Not a copy: a tool may come while the answer is written.
                tools: tools.merged,
                // A program that runs the loop itself calls from outside the turn.
                onToolCall: AsyncResource.bind(tools.run),
                onCleared: tools.cleared,
                maxToolRounds: tools.maxToolRounds,
                ...loopRoom(activeLlm((deps.turnProfiles ?? appConfig).get().llm), options),
                ...(options?.onToolEvent !== undefined ? { onToolEvent: options.onToolEvent } : {}),
              }),
          ...(options?.maxOutputTokens !== undefined
            ? { maxOutputTokens: options.maxOutputTokens }
            : {}),
          ...(options?.promptCache === true ? { promptCache: true } : {}),
          ...(options?.effort !== undefined ? { effort: options.effort } : {}),
          beforeRound: AsyncResource.bind(() => {
            route.check();
            tools.nextRound();
          }),
          signal,
        });
      }),
    toolSpecs: (options) => callTools(deps, options, { companion, reader: { readsPrivate: deps.readPoint.readsPrivate(options?.model) } }).merged,
    confirmCall: async ({ tool, args, foreign, signal }) =>
      deps.vaultTools === undefined ? nobodyToAsk(foreign) : deps.vaultTools.askForeign({ tool, args: { ...args } }, foreign, signal),
    picturesFor: (files, options) => llmTasks.run(options?.taskId, (signal) => shownTo(deps, options?.model, signal, (maker) => picturesOf(maker, files, signal))),
    pagesFor: (file, count, options) => llmTasks.run(options?.taskId, (signal) => llm.capabilities().pdfAttachments === true ? wholePdf(file) : shownTo(deps, options?.model, signal, (maker) => pagesOf(maker, file, count, signal))),
    capabilities: () => llm.capabilities(),
    // req-878 (SDK 1.160): a responder's Stop reaches its generation.
    cancelTask: (taskId) => llmTasks.cancel(taskId),
  };
}
