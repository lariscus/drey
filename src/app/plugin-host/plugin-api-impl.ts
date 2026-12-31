import { LeaveGuardService } from '../services/leave-guard.service';
import { PluginDraftsService } from '../services/plugin-drafts.service';
import { holdWhileShown } from './overlay-hold';
import { openPluginModal } from './plugin-modal';
import { windowSettingsOf } from '../../../shared/config/plugin-settings';
import type { PluginRegistrations } from '../../../shared/plugin-lifetime';
import { Injectable, Injector, effect, inject, untracked } from '@angular/core';
import type {
  BesideOptions,
  DocumentChangeEvent,
  DreyPluginApi,
  InlineSegment,
  MenuContribution,
  PluginCommand,
  PluginDescriptorForRenderer,
  PluginDocKindContrib,
  PluginSelection,
  PluginSettingsPageContrib,
  PluginWidgetContrib,
  RewriteRequest,
  Unsubscribe,
  SectionSearchPage,
  LlmModelListing,
  LlmCapabilities,
} from '../../../shared/plugin-api/renderer';
import { DockService, WidgetRegistryService } from '../dock';
import { dictationApi } from './dictation-api';
import { SettingsCategoryRegistry } from '../settings/settings-registry.service';
import { DefaultPromptsRegistry } from '../settings/default-prompts/default-prompts-registry.service';
import { createSettingsUi } from '../settings/settings-builder';
import { ConfirmationService } from '../llm';
import { KeybindingService } from '../keybindings';
import { createIconElement } from '../icons/icon';
import { createStateElement, ToastService } from '../states';
import { TagField, TagVocabularyService } from '../tags';
import { FindHeader, openPanelMenu } from '../find-header';
import { EditTargetService } from '../services/edit-target.service';
import { PaneService } from '../panes';
import { EditorService } from '../services/editor.service';
import { ConfirmDialogService } from '../services/confirm-dialog.service';
import { FileDecorationService } from '../services/file-decoration.service';
import { BranchTitlesService } from '../services/branch-titles.service';
import { FilesCommandsService } from '../services/files-commands.service';
import { FilesRootItemsService } from '../services/files-root-items.service';
import { DiffDialogService } from '../diff-view';
import { I18nService } from '../i18n';
import { LogService } from '../services/log.service';
import { PlaceMapService } from '../services/place-map.service';
import { OverlayGuardService } from '../services/overlay-guard.service';
import { SettingsService } from '../services/settings.service';
import { VaultService } from '../vault';
import { WikilinkService } from '../editor/wikilinks';
import { extractWikilinks } from '@markdown-surface/wikilink';
import { HOST_CODEMIRROR } from './runtime-exports';
import { highlightCode } from './code-highlight';
import { PickerService } from '../pickers';
import { TerminalSeamService } from '../terminal';
import { createTranscript, diagramBlock, DiagramFrame } from '../transcript';
import { ComposerChipsService, CardRenderersService, ComposerRegistryService, ConversationChatsService, ConversationContextService, ConversationPartsService, ConversationTurnsService, liveDocOf, ModelConversations, TurnVaultsService } from '../conversation';
import { createBoard, createBoardMemories } from '@board-surface/index';
import { mountMarkdownView } from './markdown-view';
import { withComments } from './report-comments';
import { StatusItemsService } from './status-items.service';
import { SectionStatesService } from './section-states.service';
import { markdownTree } from '../../../shared/markdown/tree';
import { MetaBarItemsService } from './meta-bar-items.service';
import { MetaBarMenusService } from './meta-bar-menus.service';
import { HandOverService } from './hand-over.service';
import { ElementNotesService } from './element-notes.service';
import { RailService } from '../rail';
import { PluginViewHost } from './plugin-view-host.service';
import { WorkspaceService, WorkspaceStatesService } from '../workspace';
import { ConversationTargetsService } from './conversation-targets.service';
import { PiaPresence } from '../services/pia-presence.service';
import { CONVERSATION_HOST_DESCRIPTOR } from './builtin-conversation-host';
// eslint-disable-next-line drey/module-barrel -- through the barrel this import closes a runtime ring (check-cycles)
import { CommentRevisers } from '../comments/comment-revisers.service';
// eslint-disable-next-line drey/module-barrel -- through the barrel this import closes a runtime ring (check-cycles)
import { CommentLists } from '../comments/documents';
// eslint-disable-next-line drey/module-barrel -- through the barrel this import closes a runtime ring (check-cycles)
import { ReviewRegistry } from '../comments/review-registry.service';
// eslint-disable-next-line drey/module-barrel -- through the barrel this import closes a runtime ring (check-cycles)
import { SuggestionsService } from '../comments/suggestions.service';
import { isHttpAddress } from '../../../shared/web-address';
import { docKey, isDirty, takesNoText } from '../services/open-doc';
import { caretOf, selectedIn, selectionSourceOf } from './selection-source';
import { externalDocKey } from '../../../shared/external-open';
import { isAbsoluteNotePath } from '../../../shared/conversation';
import { browserNotificationApi, showOsNotification } from './os-notify';
import { dreyHighlightStyle } from '@markdown-surface/editor-theme';
import { MermaidActionsService } from '../editor/mermaid-actions.service';
import { mermaidConfigFor } from '@markdown-surface/live-preview/mermaid-widget';
import { createChangedPage, createChangeReport, type ChangeReportDeps } from '@cards/change-report';
import { createDecisionCard } from '@cards/decision-card';
import { createQuestionCard } from '@cards/question-card';
import { createPlanCard } from '@cards/plan-card';
import type { HighlightStyle } from '@codemirror/language';
import { WindowChromeService } from '../titlebar';
import { ImageLightboxService } from '../image-viewer';
import { EditorExtensionRegistry } from './editor-extension-registry.service';
import { FrontmatterViewRegistry } from './frontmatter-view-registry.service';
import { FileOpenerRegistry } from '../services/file-opener-registry.service';
import { LinkTargetRegistry } from '../services/link-target-registry.service';
import { companionSignature } from '../../../shared/review';
import { DocKindRegistry } from './doc-kind-registry.service';
import { HomeViewRouter } from '../services/home-view-router.service';
import { ViewProposals, ViewService, type ProposalKinds } from '../views';
import { placesOf } from './places';
import { PluginSettingsHost } from './plugin-settings-host';
import {
  EditorContextMenuRegistry,
  MenuContributionsService,
  ToolbarContributionsService,
} from './menu-contributions.service';

/** Listener channels the host service backs with its own `effect()`s. */
export interface PluginApiContext {
  readonly appVersion: string;
  addDocumentListener(listener: (event: DocumentChangeEvent) => void): Unsubscribe;
  addBackendListener(event: string, listener: (data: unknown) => void): Unsubscribe;
  addVisibilityListener(listener: (hidden: boolean) => void): Unsubscribe;
}

/**
 * Builds one plugin's `DreyPluginApi` (ADR-0044). Everything a plugin can
 * reach is funnelled through the base services here — a plugin never gets a
 * service reference, only this async/callback surface.
 *
 * Stage-1 note (honest scaffolding, per the conversion plan): the surfaces
 * whose base seams land with a later stage — the composer-contribution slot
 * is the last one standing (the editor-extension / doc-kind / menu
 * registries landed with stages 2, 3 and 8A) — throw a clear "not yet
 * available" error instead of silently doing nothing, so a plugin that
 * reaches for one fails loudly at its own call site.
 */
@Injectable({ providedIn: 'root' })
export class PluginApiFactory {
  /** One page draws the diagrams of every transcript. */
  private readonly answerDiagrams = new DiagramFrame();
  private readonly editor = inject(EditorService);
  private readonly panes = inject(PaneService);
  private readonly editTarget = inject(EditTargetService);
  private readonly keys = inject(KeybindingService);
  private readonly widgets = inject(WidgetRegistryService);
  private readonly settingsPages = inject(SettingsCategoryRegistry);
  private readonly defaultPrompts = inject(DefaultPromptsRegistry);
  private readonly confirm = inject(ConfirmationService);
  private readonly dialogs = inject(ConfirmDialogService);
  private readonly toasts = inject(ToastService);
  /** req-891: what each board keeps for the window's life (scroll, filters), per board id, over new mounts. */
  private readonly boardMemories = createBoardMemories();
  private readonly windowChrome = inject(WindowChromeService);
  private readonly lightbox = inject(ImageLightboxService);
  private readonly settings = inject(SettingsService);
  private readonly overlayGuard = inject(OverlayGuardService);
  private readonly leaveGuards = inject(LeaveGuardService);
  private readonly drafts = inject(PluginDraftsService);
  private readonly extensions = inject(EditorExtensionRegistry);
  private readonly frontmatterViews = inject(FrontmatterViewRegistry);
  private readonly fileOpeners = inject(FileOpenerRegistry);
  private readonly linkTargets = inject(LinkTargetRegistry);
  private readonly docKinds = inject(DocKindRegistry);
  private readonly homeViews = inject(HomeViewRouter);
  private readonly views = inject(ViewService);
  private readonly viewProposals = inject(ViewProposals);
  /** The document kinds as a proposed view names them and opens its tabs (req-746). */
  private readonly proposalKinds: ProposalKinds = {
    list: () => this.docKinds.kinds(),
    restore: (kind, path) => this.docKinds.get(kind)?.restore(path, null),
  };
  private readonly menuContributions = inject(MenuContributionsService);
  private readonly contextMenuItems = inject(EditorContextMenuRegistry);
  private readonly toolbarButtons = inject(ToolbarContributionsService);
  private readonly mermaidActions = inject(MermaidActionsService);
  private readonly statusItems = inject(StatusItemsService);
  private readonly rail = inject(RailService);
  private readonly pluginViews = inject(PluginViewHost);
  private readonly workspaces = inject(WorkspaceService);
  private readonly workspaceStates = inject(WorkspaceStatesService);
  private readonly filesRootItems = inject(FilesRootItemsService);
  private readonly branchTitles = inject(BranchTitlesService);
  private readonly conversationTargets = inject(ConversationTargetsService);
  private readonly conversationTurns = inject(ConversationTurnsService);
  /** Milestone 857's second later change: a turn's tab text is the editor's, bound to the path in the base. */
  // Review of 95f3e3f18: a turn's note names its vault; a file outside the vaults is keyed by its absolute path.
  private readonly liveWired = this.conversationTurns.useLiveDocuments((path, vaultId) => {
    const key = vaultId !== undefined ? docKey(vaultId, path) : isAbsoluteNotePath(path) ? externalDocKey(path) : path;
    return liveDocOf(this.editor.resolveDoc(key), vaultId ?? this.appInjector.get(VaultService).activeVaultId());
  });
  private readonly conversationContext = inject(ConversationContextService);
  private readonly conversationParts = inject(ConversationPartsService);
  private readonly turnVaults = inject(TurnVaultsService);
  private readonly composerRegistry = inject(ComposerRegistryService);
  private readonly cardRenderers = inject(CardRenderersService);
  private readonly composerChips = inject(ComposerChipsService);
  private readonly commentRevisers = inject(CommentRevisers);
  private readonly reviewRegistry = inject(ReviewRegistry);
  private readonly suggestions = inject(SuggestionsService);
  private readonly log = inject(LogService);
  private readonly decorations = inject(FileDecorationService);
  private readonly sectionStates = inject(SectionStatesService);
  private readonly metaBarItems = inject(MetaBarItemsService);
  private readonly metaBarMenus = inject(MetaBarMenusService);
  private readonly handOver = inject(HandOverService);
  private readonly elementNotes = inject(ElementNotesService);
  private readonly pia = inject(PiaPresence);
  private readonly filesCommands = inject(FilesCommandsService);
  private readonly diffDialog = inject(DiffDialogService);
  private readonly i18n = inject(I18nService);
  private readonly modelConversations = new ModelConversations({
    chats: inject(ConversationChatsService),
    turns: this.conversationTurns,
    llmEnabled: () => this.settings.config()?.llm.enabled ?? false,
    t: (key, params) => this.i18n.t(key, params),
  });
  private readonly pickers = inject(PickerService);
  private readonly terminals = inject(TerminalSeamService);
  /**
   * Resolves services at call time instead of at construction
   * (`TagVocabularyService` — its first vocabulary pull waits for the
   * first tag field — `WikilinkService`, `VaultService`).
   */
  private readonly appInjector = inject(Injector);

  /**
   * It stands before any plugin registers, as `ViewService` above brings it along: it keeps the stored layout and
   * puts each panel into its stored place as the panel arrives (`DockService.storedActive`).
   */
  private readonly dock = inject(DockService);
  private readonly places = placesOf({ dock: this.dock, panels: this.widgets, views: this.views, settings: this.settingsPages, commands: this.keys });

  /** What the report of a planned change and its pages are drawn with. */
  private changeReportDeps(): ChangeReportDeps {
    const t: ChangeReportDeps['t'] = (key, params) => this.i18n.facade.t(key, params);
    const icon = (name: string, size?: number): SVGElement => createIconElement(name, size);
    const render = (source: string, near: HTMLElement): ReturnType<DiagramFrame['draw']> => this.answerDiagrams.draw(source, mermaidConfigFor(near), near);
    return { t, icon, diagram: (source, asText) => diagramBlock({ t, icon, render }, source, asText) };
  }

  create(
    plugin: PluginDescriptorForRenderer,
    context: PluginApiContext,
    registrations: PluginRegistrations,
  ): DreyPluginApi {
    const track = (letGo: Unsubscribe): Unsubscribe => registrations.track(letGo);
    const pluginId = plugin.id;
    // req-883: the base's context providers read the focus document and the selection here.
    this.conversationContext.useSources({
      labels: { document: this.i18n.t('chat.context.document'), selection: this.i18n.t('chat.context.selection') },
      // SDK 1.179: a read-only claimed file (untrusted, a worker's) never rides as the document or its selection.
      focusDocument: () => {
        const key = this.panes.middlePath() ?? this.editor.activePath();
        return this.editor.isReadOnlyDoc(key) ? null : key;
      },
      edited: (key) => {
        const doc = this.editor.docFor(key);
        return doc !== null && isDirty(doc);
      },
      // M1: the selection's file by path and vault — main judges it where it lies, never in the active vault by its key.
      selection: () => {
        const selection = this.selection();
        const key = this.editor.activePath();
        if (selection === null || this.editor.isReadOnlyDoc(key)) {
          return null;
        }
        // M3 (review round 4): a never-saved tab says so; an external file is named by its absolute path.
        return selectionSourceOf(key, selection.text, this.editor.docFor(key));
      },
    });
    // What a plugin sets by its id is taken back with it.
    track(() => this.decorations.clear(pluginId));
    track(() => this.sectionStates.clear(pluginId));
    track(() => this.metaBarItems.clear(pluginId));
    track(() => this.metaBarMenus.clear(pluginId));
    track(() => this.workspaceStates.clear(pluginId));
    track(() => this.filesRootItems.clear(pluginId));
    const invokeBackend = (method: string, payload?: unknown): Promise<unknown> =>
      window.dreyApi.invokePlugin(pluginId, method, payload).catch((error: unknown) => {
        // Electron wraps a handler throw into "Error invoking remote method
        // '<channel>': Error: <original>" — plugins surface err.message to
        // users, so unwrap the wrapper before it reaches them.
        if (error instanceof Error) {
          const cleaned = error.message.replace(
            /^Error invoking remote method '[^']*':\s*(?:Error:\s*)?/,
            '',
          );
          if (cleaned !== error.message) {
            throw new Error(cleaned);
          }
        }
        throw error;
      });

    const toOpenDoc = (doc: {
      vaultId: string | null;
      path: string;
      name: string;
      kind: string;
      savedContent: string;
      bufferContent: string;
      readOnly?: boolean;
      otherEncoding?: boolean;
      file?: { readonly vaultId: string; readonly path: string };
    }) => ({
      vaultId: doc.vaultId,
      path: doc.path,
      name: doc.name,
      kind: doc.kind,
      dirty: doc.savedContent !== doc.bufferContent,
      buffer: doc.bufferContent,
      saved: doc.savedContent,
      ...(doc.readOnly === true ? { readOnly: true } : {}),
      ...(doc.otherEncoding === true ? { otherEncoding: true } : {}),
      ...(doc.file === undefined ? {} : { file: doc.file }),
    });

    const api: DreyPluginApi = {
      pluginId,
      manifest: plugin.manifest,
      app: { appVersion: context.appVersion },
      documents: {
        active: () => {
          const path = this.editor.activePath();
          const doc = path === null ? null : this.editor.docFor(path);
          if (doc === null) {
            return null;
          }
          return { ...toOpenDoc(doc), selection: this.selection(), caret: caretOf(this.editTarget.view) };
        },
        // SDK 1.129 (req-763): the focus document is the middle of the band -- the active document -- whichever
        // column has the caret; with nothing on the band, the caret's document (a docked editor).
        focus: () => {
          const path = this.panes.middlePath() ?? this.editor.activePath();
          const doc = path === null ? null : this.editor.docFor(path);
          if (doc === null) {
            return null;
          }
          const inIt = path === this.editor.activePath();
          return { ...toOpenDoc(doc), selection: inIt ? this.selection() : null, caret: inIt ? caretOf(this.editTarget.view) : null };
        },
        get: (path, opts) => {
          const doc = this.editor.resolveDoc(path, opts?.vaultId);
          return doc === null ? null : toOpenDoc(doc);
        },
        list: () => this.editor.openDocs().map(toOpenDoc),
        open: (path, line, opts) => {
          if (line === undefined) {
            return this.editor.openFile(path, opts?.vaultId, {
              split: opts?.split,
              ...this.anchor(opts),
              viewMode: opts?.viewMode,
            });
          }
          return this.editor.openFileAt(path, line, opts?.vaultId, {
            split: opts?.split,
            ...this.anchor(opts),
            viewMode: opts?.viewMode,
          });
        },
        openFile: (absolutePath, opts) =>
          this.editor.openExternalFile(absolutePath, {
            ...(opts?.viewMode === undefined ? {} : { viewMode: opts.viewMode }),
            ...(opts?.split === undefined ? {} : { split: opts.split }),
            ...this.anchor(opts),
          }),
        openScratch: (path, content) => this.editor.openScratch(path, content),
        addDoc: (kind, key, name, opts) => {
          // A clear failure at the plugin's own call site beats a tab that
          // renders the "kind not available" empty state (ADR-0044).
          if (this.docKinds.get(kind) === undefined) {
            throw new Error(`documents.addDoc: doc kind "${kind}" is not registered`);
          }
          // The kind's home view (SDK 1.39) comes up first, so the tab lands there.
          if (opts?.stayInView !== true && opts?.behind !== true) {
            this.homeViews.enter(this.docKinds.get(kind)?.homeView);
          }
          this.editor.addPluginDoc(kind, key, name, { split: opts?.split, ...(opts?.behind === true ? { behind: true } : {}), ...this.anchor(opts), ...(opts?.file !== undefined ? { file: opts.file } : {}) });
        },
        registerFileOpener: (opener) => track(this.fileOpeners.register(opener)),
        rename: (path, name) => this.editor.renameDoc(path, name),
        close: async (path, opts) => {
          const doc = this.editor.resolveDoc(path, opts?.vaultId);
          return doc === null ? false : this.editor.closeTab(doc.key);
        },
        insertAtCursor: (text) => {
          if (text === '' || this.editor.activePath() === null || this.editor.activeKind() !== 'text') {
            return false;
          }
          this.editor.requestInsertText(text);
          return true;
        },
        setBuffer: (path, content, opts) => {
          const doc = this.editor.resolveDoc(path, opts?.vaultId);
          if (doc !== null && doc.kind === 'text' && !takesNoText(doc)) {
            this.editor.updateBuffer(doc.key, content);
            return true;
          }
          return false;
        },
        save: (path, options) =>
          this.editor.save({
            ...(path !== undefined ? { path } : {}),
            ...(options?.vaultId !== undefined ? { vaultId: options.vaultId } : {}),
            ...(options?.runOnSaveActions !== undefined
              ? { runOnSaveActions: options.runOnSaveActions }
              : {}),
          }),
        requestRewrite: async (request: RewriteRequest) => {
          const confirmed = await this.confirm.request({
            title: request.title,
            ...(request.summary !== undefined ? { summary: request.summary } : {}),
            previewStyle: request.previewStyle,
            before: request.before,
            after: request.after,
          });
          if (!confirmed) {
            return 'declined';
          }
          const doc = this.editor.resolveDoc(request.path, request.vaultId);
          return doc !== null && (await this.editor.applyRewrite(doc.key, request.after, { before: request.before })) ? 'written' : 'not-written';
        },
        onChange: (listener) => track(context.addDocumentListener(listener)),
      },
      vault: {
        listVaults: () => window.dreyApi.listVaults(),
        activeWorkspace: async () => {
          await this.workspaces.ready;
          const active = this.workspaces.active();
          return active === null ? null : { id: active.id, name: active.name, color: active.color };
        },
        readFile: (path, opts) => window.dreyApi.readVaultFile(path, opts?.vaultId),
        writeFile: (path, content, opts) =>
          window.dreyApi.writeVaultFile(
            path,
            content,
            opts?.vaultId,
            writeOptions(opts, opts?.baseModifiedMs === undefined ? {} : { baseModifiedMs: opts.baseModifiedMs }),
          ),
        readBinary: (path, opts) => window.dreyApi.readVaultBinary(path, opts?.vaultId),
        writeBinary: (path, bytes, opts) =>
          window.dreyApi.writeVaultBinary(
            path,
            bytes,
            opts?.vaultId,
            writeOptions(opts, opts?.replaces === undefined ? {} : { replaces: opts.replaces }),
          ),
        saveAsset: (bytes, ext, noteRelPath, opts) =>
          invokeBackend('drey.vault.saveAsset', {
            bytes,
            ext,
            noteRelPath,
            ...(opts?.vaultId !== undefined ? { vaultId: opts.vaultId } : {}),
            ...(opts?.name !== undefined ? { name: opts.name } : {}),
          }) as Promise<string>,
        // D-161: one walk per push, shared with the Files panel.
        listFiles: (opts) => this.appInjector.get(VaultService).readTree(opts?.vaultId),
        onChanged: (listener) =>
          track(
            window.dreyApi.onVaultChanged((push) => {
              // A plugin's listener may run before the Files panel's: the
              // push is marked first, so a tree read now never joins a walk
              // that started before the change (D-161 review).
              this.appInjector.get(VaultService).notePush(push);
              // The plugins will react -- refresh the dock's plugin statuses.
              this.widgets.bumpStatusTick();
              listener();
            }),
          ),
      },
      files: {
        registerContextMenuItems: (items) =>
          track(this.filesCommands.register(items)),
        setRootItem: (vaultId, item) => {
          if (registrations.allows()) {
            this.filesRootItems.set(pluginId, vaultId, item);
          }
        },
        registerBranchTitles: (titles) => track(this.branchTitles.register(titles)),
        branchTitles: (repo) => this.branchTitles.of(repo),
      },
      comments: {
        registerReviser: (reviser) => track(this.commentRevisers.register(pluginId, reviser)),
        suggest: (request) =>
          this.suggestions.suggest({
            vaultId: request.vaultId ?? this.editor.openVaultId(),
            path: request.path,
            after: request.after,
            author: request.author ?? companionSignature(this.i18n.names()['pia']),
            why: request.why,
          }),
        openChanges: (vaultId, path) => this.suggestions.openChangeCount(vaultId, path),
        acceptOpenChanges: (vaultId, path) => this.suggestions.acceptOpen(vaultId, path),
        // SDK 1.127 (req-698): where a document's Review gets its profiles and its model.
        registerReviewProfiles: (source) => track(this.reviewRegistry.registerProfiles(pluginId, source)),
        reviewProfiles: () => this.reviewRegistry.profiles(),
      },
      elementNotes: this.elementNotes.apiFor(pluginId, track),
      skills: { list: () => window.dreyApi!.listSkills() },
      conversations: {
        registerTargets: (provider) => track(this.conversationTargets.register(pluginId, provider)),
        select: (targetId, chat) => this.conversationTargets.select(targetId, chat),
        // req-945 B2 (SDK 1.174): what a plugin adds around the conversations the base host draws.
        // SDK 1.280 (ADR-0219): Pia's switch.
        piaOn: () => this.pia.on(),
        onPiaChange: (listener) => track(this.pia.onChange(listener)),
        registerStrip: (strip, place) => track(this.conversationParts.registerStrip(strip, place)),
        registerDictation: (source) => track(this.conversationParts.registerDictation(source)),
        // req-878 (SDK 1.160): responders — named here, turned in main or through a target's adapter.
        registerResponder: (responder) => track(this.conversationTurns.register(responder)),
        // D-312: the turn names the plugin that started it; the built-in conversation host — its own descriptor object,
        // never an id a plugin could take — is the base. Main judges a main responder's turn, this service a target's.
        startTurn: (responderId, turn, sink) =>
          this.conversationTurns.start(responderId, turn, sink ?? {}, {
            targets: this.conversationTargets.targets(),
            ownerOf: (targetId) => this.conversationTargets.ownerOf(targetId),
            ...(plugin === CONVERSATION_HOST_DESCRIPTOR ? {} : { caller: pluginId }),
          }),
        // req-883 (SDK 1.163): context providers, gathered as blocks.
        registerContext: (provider) => track(this.conversationContext.registerFor(pluginId, provider)),
        // SDK 1.185 (owner, 2026-12-20): no Vault chip — a turn reaches every vault of the workspace in front.
        turnVaults: (options) => this.turnVaults.vaults(options),
        registerSlashSource: (source) => track(this.composerRegistry.registerSlashSource(source)),
        // req-942 (SDK 1.167): card renderers, each in its plugin's namespace.
        registerCardRenderer: (renderer) => track(this.cardRenderers.register(pluginId, renderer)),
        // req-944 (SDK 1.169): the plugins' chips and `@` sources, each in its plugin's namespace and conversations.
        registerComposerChip: (chip) => track(this.composerChips.registerChip(pluginId, chip)),
        registerMentionSource: (source) => track(this.composerChips.registerMentionSource(pluginId, source)),
        // req-962 (SDK 1.175): a conversation over the base's chat notes, stopped with its plugin.
        openModelConversation: (spec) => {
          let letGo: Unsubscribe = () => undefined;
          const conversation = this.modelConversations.open(pluginId, spec, () => letGo());
          letGo = track(() => conversation.dispose());
          return conversation;
        },
      },
      commands: {
        register: (command: PluginCommand) => {
          // `global` rides along (SDK 1.37): the chord registers with the
          // OS, not the in-window keymap.
          this.keys.register(command);
          // A disabled plugin's command leaves the palette, the shortcuts page and the
          // system-wide chords (req-606) -- no inert stand-in stays behind.
          return track(() => this.keys.unregister(command));
        },
        run: (id, payload) => this.keys.run(id, payload),
        has: (id) => this.keys.has(id),
        shortcut: (id) => this.keys.hint(id),
        onShortcutsChange: (listener) => {
          const watch = effect(
            () => {
              this.keys.all();
              untracked(listener);
            },
            { injector: this.appInjector },
          );
          return track(() => watch.destroy());
        },
      },
      // The renderer's one catalog instance (SDK 1.46, ADR-0091): the same
      // object `I18nService` wraps, so a plugin's strings and the base's
      // share the missing-key report. The names a plugin sets stand while it runs.
      i18n: this.i18n.pluginFacade(pluginId, track),
      ui: {
        registerWidget: (widget: PluginWidgetContrib) => track(this.widgets.registerPluginWidget(widget)),
        // Deprecated with SDK 1.226: Search has no modes. A plugin that still offers one keeps running, and the log says why nothing shows.
        registerFindMode: (mode) => {
          this.log.record('warn', `plugin "${pluginId}" registers the find mode "${mode.id}": nothing draws modes since SDK 1.226`);
          return () => undefined;
        },
        findModes: () => [],
        createFindHeader: (options) =>
          new FindHeader(
            {
              t: (key, params) => this.i18n.t(key, params),
              vocabulary: this.appInjector.get(TagVocabularyService),
              toNote: () => this.editTarget.view?.focus(),
            },
            options,
          ),
        openPanelMenu: (anchor, rows, onClose) =>
          openPanelMenu(anchor, rows, (menu) => void holdWhileShown(menu, () => this.overlayGuard.acquire(), () => undefined), onClose),
        refreshStatus: () => this.widgets.bumpStatusTick(),
        onFindModesChange: () => () => undefined,
        registerSettingsPage: (page: PluginSettingsPageContrib) =>
          track(this.settingsPages.registerPluginPage(page, PluginSettingsHost)),
        settings: createSettingsUi(),
        registerWorkspaceSettingsCard: (card) => track(this.settingsPages.registerWorkspaceCard(card)),
        registerDefaultPromptSource: (source) => track(this.defaultPrompts.register(source)),
        registerDocKind: (kind: PluginDocKindContrib) => track(this.docKinds.register(kind)),
        switchView: (id) => this.views.switchTo(id),
        activeViewId: () => this.views.activeId(),
        onActiveViewChange: (listener) => track(this.views.onActiveChange(listener)),
        // SDK 1.125 (req-746): a view a model proposes -- checked and clamped here, kept as the owner's own view.
        viewProposals: {
          facts: () => this.viewProposals.facts(this.proposalKinds),
          check: (proposal) => this.viewProposals.check(proposal, this.proposalKinds),
          keep: (proposal) => this.viewProposals.keep(proposal, this.proposalKinds),
        },
        places: this.places,
        registerMenuContributions: (items: readonly MenuContribution[]) =>
          track(this.menuContributions.register(items)),
        revealWidget: (id) => this.dock.openAndExpand(id),
        showModal: (mount, options) =>
          registrations.untilEnd((ended) =>
            openPluginModal(mount, options ?? {}, {
              holdOverlay: () => {
                const release = this.overlayGuard.acquire();
                return () => {
                  release();
                  ended();
                };
              },
              failed: (where, error) => this.log.record('error', `plugin "${pluginId}" modal ${where} failed: ${String(error)}`),
            }),
          ),
        holdOverlay: (element, onFolded) =>
          registrations.untilEnd((ended) =>
            holdWhileShown(
              element,
              () => this.overlayGuard.acquire(),
              (folded) => {
                ended();
                if (folded) {
                  onFolded?.();
                }
              },
            ),
          ),
        registerLeaveGuard: (guard) => track(this.leaveGuards.register(guard)),
        showMessage: (message, title) => this.dialogs.message({ message, title }),
        confirm: (request) => this.dialogs.confirm(request),
        notify: (request) => showOsNotification(request, () => this.windowChrome.focus(), browserNotificationApi()),
        createTagField: (opts) => {
          // Same component the base entry drawer mounts (milestone 33):
          // vocabulary + prefix colors come from the base tag vocabulary
          // service, so plugin panels and base surfaces always agree.
          const field = new TagField(this.appInjector.get(TagVocabularyService), {
            values: opts.values ?? [],
            onChange: opts.onChange,
            ...(opts.placeholder !== undefined ? { placeholder: opts.placeholder } : {}),
            ...(opts.ariaLabel !== undefined ? { ariaLabel: opts.ariaLabel } : {}),
            ...(opts.completions !== undefined ? { completions: opts.completions } : {}),
            ...(opts.freeText !== undefined ? { freeText: opts.freeText } : {}),
          });
          return field;
        },
        createMarkdownView: (opts) => mountMarkdownView(this.appInjector, opts),
        highlightCode: async (code, lang) =>
          highlightCode(code, lang, await this.codeHighlightStyle()),
        icon: (name, size) => createIconElement(name, size),
        state: (spec) => createStateElement(spec, (name) => createIconElement(name)),
        toast: (request) => this.toasts.show(request),
        createTranscript: (options) =>
          createTranscript(
            {
              highlight: async (code, lang) => highlightCode(code, lang, await this.codeHighlightStyle()),
              t: (key, params) => this.i18n.facade.t(key, params),
              formatDayDate: (date, now) => this.i18n.facade.formatDayDate(date, now),
              formatTime: (date) => this.i18n.facade.formatTime(date),
              icon: (name, size) => createIconElement(name, size),
              activeVaultId: () => this.appInjector.get(VaultService).activeVaultId(),
              // req-582: a diagram in an answer is drawn as the editor draws it, in a page where nothing loads.
              diagram: (source, near) => this.answerDiagrams.draw(source, mermaidConfigFor(near), near),
              placeMap: (source) => this.appInjector.get(PlaceMapService).forAnswer(source),
            },
            options,
          ),
        // req-944 (SDK 1.169): the base's chip row of a composer.
        createBoard: (options) =>
          createBoard(
            {
              t: (key, params) => this.i18n.facade.t(key, params),
              icon: (name, size) => createIconElement(name, size),
              storage: boardStorage(),
              memory: this.boardMemories.of(options.id),
            },
            options,
          ),
        pickDate: (options) => this.pickers.pickDate(options),
        pickColor: (options) => this.pickers.pickColor(options),
        // req-895: the one question card, its words from the host's catalog.
        createQuestionCard: (view, callbacks) => createQuestionCard(view, { t: (key, params) => this.i18n.facade.t(key, params), icon: (name, size) => createIconElement(name, size) }, callbacks),
        createDecisionCard: (view, callbacks, begun) => createDecisionCard(view, { t: (key, params) => this.i18n.facade.t(key, params), icon: (name, size) => createIconElement(name, size), enlarge: (src) => this.lightbox.open(src) }, callbacks, begun),
        // req-896: the one plan card, its words from the catalog and its icons the host's.
        createPlanCard: (view, callbacks) => createPlanCard(view, { t: (key, params) => this.i18n.facade.t(key, params), icon: (name) => createIconElement(name) }, callbacks),
        createCommentList: (spec) => {
          const handle = this.appInjector.get(CommentLists).create(spec);
          track(() => handle.dispose());
          return handle;
        },
        createChangeReport: (view, callbacks, comments) => withComments(this.appInjector, comments, this.changeReportDeps(), (deps) => createChangeReport(view, deps, callbacks)),
        createChangedPage: (view, comments) => withComments(this.appInjector, comments, this.changeReportDeps(), (deps) => createChangedPage(view, deps)),
        terminal: this.terminals,
        setPanelMaximized: (widgetId, maximized) => this.dock.setMaximized(widgetId, maximized),
        panelMaximized: (widgetId) => this.dock.isMaximized(widgetId),
        onPanelMaximizedChange: (listener) => track(this.dock.onMaximizedChange(listener)),
        registerRailItem: (spec) => {
          const handle = this.rail.register(pluginId, spec, (path) => {
            if (spec.opens.kind === 'tab') {
              this.docKinds.get(spec.opens.docKind)?.restore(path, null);
            }
          });
          return { ...handle, dispose: track(() => handle.dispose()) };
        },
        registerView: (spec) => {
          const handle = this.pluginViews.register(pluginId, spec, {
            // A plugin document of a frame view opens the way a restored session opens it; a kind no plugin
            // registers now cannot be opened, and the document area skips the tab with a log line.
            opener: (kind, path) => {
              const docKind = this.docKinds.get(kind);
              if (docKind === undefined) {
                throw new Error(`no document kind "${kind}" is registered`);
              }
              docKind.restore(path, null);
            },
            // A vault file opens the way a click in Files opens it, beside the column's other tabs.
            files: async (file) => {
              if (this.editor.resolveDoc(file) === null) {
                await this.editor.openFile(file, undefined, { keepFocused: true });
              }
              return this.editor.resolveDoc(file) !== null;
            },
          });
          return { ...handle, dispose: track(() => handle.dispose()) };
        },
        createStatusItem: (spec) => {
          const handle = this.statusItems.create(spec);
          return { ...handle, dispose: track(() => handle.dispose()) };
        },
        reportWorkspaceStates: (states) => {
          if (registrations.allows()) {
            this.workspaceStates.report(pluginId, states);
          }
        },
        setFileDecorations: (vaultId, decorations) => {
          if (registrations.allows()) {
            this.decorations.set(pluginId, vaultId, decorations);
          }
        },
        setSectionStates: (vaultId, path, states) => {
          if (registrations.allows()) {
            this.sectionStates.set(pluginId, vaultId, path, states);
          }
        },
        sectionStates: (vaultId, path) => this.sectionStates.statesFor(vaultId, path),
        onSectionStatesChange: (listener) => track(this.sectionStates.onChange(listener)),
        showDiff: (request) => this.diffDialog.show(request),
      },
      editor: {
        cm: HOST_CODEMIRROR,
        registerExtension: (slot, factory) =>
          track(this.extensions.register(pluginId, slot, factory)),
        registerContextMenuItems: (items) => track(this.contextMenuItems.register(items)),
        registerToolbarButtons: (buttons) => track(this.toolbarButtons.register(buttons)),
        registerMermaidActions: (actions) => track(this.mermaidActions.register(actions)),
        registerFrontmatterView: (view) => track(this.frontmatterViews.register(pluginId, view)),
        setMetaBarItem: (vaultId, path, item) => {
          if (registrations.allows()) {
            this.metaBarItems.set(pluginId, vaultId, path, item);
          }
        },
        markdownTree,
        setMetaBarMenu: (vaultId, path, menu) => {
          if (registrations.allows()) {
            this.metaBarMenus.set(pluginId, vaultId, path, menu);
          }
        },
        registerHandOver: (provider, extras) => track(this.handOver.register(pluginId, provider, extras)),
        handOverAction: (vaultId, path) => this.handOver.answer(vaultId, path),
        handOverOrder: (text) => this.handOver.order(text),
        takesOrders: () => this.handOver.takesOrders(),
        workAnswer: () => this.handOver.workAnswer(),
        workPlugin: () => this.handOver.workPlugin(),
      },
      search: {
        // Routed through the host's reserved methods so the surface reads
        // whichever plugin registered the section-search provider. `scope`
        // (ADR-0051) defaults to the active vault main-side.
        searchSectionsPage: (query, scope, page) =>
          invokeBackend('drey.search.sectionsPage', {
            query,
            ...(scope !== undefined ? { scope } : {}),
            page,
          }) as Promise<SectionSearchPage>,
      },
      links: {
        // Base-owned grammar + resolver (SDK 1.11): plugins render
        // wikilinks without carrying a copy of either. The services are
        // resolved lazily — WikilinkService → VaultService/EditorService
        // sits outside this factory's constructor closure (same pattern
        // as createTagField).
        parseInline: (text) => {
          const segments: InlineSegment[] = [];
          let cursor = 0;
          for (const link of extractWikilinks(text)) {
            if (link.index > cursor) {
              segments.push({ kind: 'text', text: text.slice(cursor, link.index) });
            }
            segments.push({
              kind: 'wikilink',
              target: link.target,
              anchor: link.anchor,
              alias: link.alias,
            });
            cursor = link.index + link.length;
          }
          if (cursor < text.length) {
            segments.push({ kind: 'text', text: text.slice(cursor) });
          }
          return segments;
        },
        resolve: (target, fromVaultId) => {
          const links = this.appInjector.get(WikilinkService);
          const from = fromVaultId ?? this.appInjector.get(VaultService).activeVaultId();
          if (from === null) {
            return null;
          }
          const found = links.locate(target, from, null);
          return found === null ? null : { vaultId: found.vaultId, path: found.path };
        },
        hint: (target, fromVaultId) => {
          const links = this.appInjector.get(WikilinkService);
          const from = fromVaultId ?? this.appInjector.get(VaultService).activeVaultId();
          const hint = links.inspect(target, from, null);
          return hint === null
            ? { found: false, title: links.missingTitle(target, from) }
            : { found: true, title: hint.title ?? `[[${target}]]` };
        },
        onChange: (listener) => track(this.appInjector.get(WikilinkService).onChange(listener)),
        registerTarget: (contrib) => track(this.linkTargets.register(contrib)),
        open: (target, anchor, fromVaultId) => {
          const links = this.appInjector.get(WikilinkService);
          // Editor semantics (SDK 1.11): unresolved → create-and-open in
          // the context vault. `fromPath` stays null — a chat has no
          // linking note, so sibling preference cannot apply.
          return links.open(target, anchor ?? null, fromVaultId ?? this.appInjector.get(VaultService).activeVaultId(), null);
        },
        // SDK 1.138: an address on the web leaves through the base's one door for links
        // (`app:open-external`); main guards it again. Anything but http(s) opens nothing.
        openExternal: (url) => {
          const address = url.trim();
          return isHttpAddress(address) ? window.dreyApi.openExternal(address) : Promise.resolve();
        },
      },
      settings: {
        get: async <T>(key: string) => (await invokeBackend('drey.config.get', { key })) as
          | T
          | undefined,
        set: async <T>(key: string, value: T) => {
          await invokeBackend('drey.config.set', { key, value });
        },
      },
      drafts: {
        read: (key) => this.drafts.read(pluginId, key),
        keep: (key, text) => this.drafts.keep(pluginId, key, text),
        drop: (key) => this.drafts.keep(pluginId, key, ''),
      },
      appConfig: {
        get: async () => {
          const others = ((await window.dreyApi.getToolsStatus?.()) ?? []).length > 0 || (await invokeBackend('drey.abilities.reachesWorld').catch(() => false)) === true;
          return windowSettingsOf(await window.dreyApi.getConfig(), others);
        },
      },
      backend: {
        invoke: (method, payload) => invokeBackend(method, payload),
        on: (event, listener) => track(context.addBackendListener(event, listener)),
      },
      llm: {
        // Always present; `enabled()` reads the live persisted config. The
        // main-side facade rejects anyway when the switch is off, so a
        // plugin never needs a null-check to bind to the surface.
        enabled: () => this.settings.config()?.llm.enabled ?? false,
        listModels: () =>
          invokeBackend('drey.llm.listModels') as Promise<LlmModelListing>,
        chooseModel: async (model) => {
          await invokeBackend('drey.llm.chooseModel', { model });
        },
        capabilities: () => invokeBackend('drey.llm.capabilities') as Promise<LlmCapabilities>,
        cancelTask: (taskId) => window.dreyApi.cancelLlmTask(taskId),
        onCapabilitiesChanged: (listener) =>
          track(window.dreyApi.onLlmCapabilitiesChanged(listener)),
      },
      usage: {
        budgets: () => window.dreyApi.budgets(),
        setBudget: (change) => window.dreyApi.setBudget(change),
        addSpend: async (report) => {
          await invokeBackend('drey.usage.addSpend', report).catch(() => undefined);
        },
        onChanged: (listener) => track(window.dreyApi.onBudgetsChanged(listener)),
      },
      dictation: dictationApi(navigator.userAgent, window.dreyApi),
      env: {
        onNativeSurfaceVisibility: (listener) => track(context.addVisibilityListener(listener)),
      },
    };

    return api;
  }

  /** The highlight style: the Drey token style, which follows the Dark and Light tokens (req-500). */
  private codeHighlightStyle(): Promise<HighlightStyle> {
    return Promise.resolve(dreyHighlightStyle);
  }

  /** The tab a new one lands beside, by its key: a path alone may be open from two vaults. */
  private anchor(opts: BesideOptions | undefined): { beside?: string } {
    const doc = opts?.beside === undefined ? null : this.editor.resolveDoc(opts.beside, opts.besideVaultId);
    return doc === null ? {} : { beside: doc.key };
  }

  private selection(): PluginSelection | null {
    return selectedIn(this.editTarget.view);
  }
}

/** The window's localStorage for a board's folds and sorts; null where it is blocked (the board keeps them for its life). */
function boardStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The options of one write; undefined when there are none. */
function writeOptions<T extends object>(opts: { readonly announce?: boolean } | undefined, guard: T): (T & { announce?: boolean }) | undefined {
  const all = { ...(opts?.announce === true ? { announce: true } : {}), ...guard };
  return Object.keys(all).length === 0 ? undefined : all;
}
