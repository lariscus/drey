import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import type {
  DocumentChangeEvent,
  PluginDescriptorForRenderer,
  PluginRendererModule,
  Unsubscribe,
} from '../../../shared/plugin-api/renderer';
import { modalOpen, onModalOpen } from '@cards/modal-focus';
import { PaneService } from '../panes';
import { I18nService } from '../i18n';
import { EditorService } from '../services/editor.service';
import { EditTargetService } from '../services/edit-target.service';
import { DocKindRegistry } from './doc-kind-registry.service';
import { LayoutGestureService } from '../services/layout-gesture.service';
import { LogService } from '../services/log.service';
import { OverlayGuardService } from '../services/overlay-guard.service';
import { PluginCatalogService } from '../services/plugin-catalog.service';
import { UnsavedTabsService } from '../services/unsaved-tabs.service';
import { WidgetRegistryService } from '../dock';
import { PiaSwitch } from './pia-switch';
import { PiaPresence } from '../services/pia-presence.service';
import { PIA_PLUGIN } from '../../../shared/pia-switch';
import { PluginApiFactory } from './plugin-api-impl';
import { ConversationPartsService, type ConversationHostParts, type DraftDisk } from '../conversation';
import { ConversationTargetsService } from './conversation-targets.service';
import { SettingsCategoryRegistry } from '../settings/settings-registry.service';
import { CONVERSATION_HOST_DESCRIPTOR, conversationHostModule } from './builtin-conversation-host';
import { basePartDescriptor } from './base-part';
import { PanelWiringService } from './panel-wiring.service';
import { createSearchModule } from '../search';
import { parseConversationPrivacy } from '../../../shared/conversation';
import { endInTime, PLUGIN_END_LIMIT_MS, PLUGIN_START_LIMIT_MS, PluginRegistrations, startInTime } from '../../../shared/plugin-lifetime';
import { selectedIn } from './selection-source';
import { PLUGIN_MODULE_LOADER, moduleDefault } from './plugin-module-loader';

/** How long buffer edits coalesce before a `buffer-changed` event fires. */
const BUFFER_DEBOUNCE_MS = 150;
/** How long selection changes coalesce before a `selection-changed` event fires (req-490). */
const SELECTION_DEBOUNCE_MS = 120;

interface ActivatedRendererPlugin {
  readonly descriptor: PluginDescriptorForRenderer;
  module: PluginRendererModule | null;
  readonly registrations: PluginRegistrations;
  readonly documentListeners: Set<(event: DocumentChangeEvent) => void>;
  readonly backendListeners: Map<string, Set<(data: unknown) => void>>;
  readonly visibilityListeners: Set<(hidden: boolean) => void>;
}

/** A plugin's loaded code, or why it did not load; `tookMs` counts against the limit of its start. */
interface FetchedCode {
  readonly imported?: unknown;
  readonly loadError?: unknown;
  readonly tookMs?: number;
}

/**
 * The renderer plugin host (ADR-0044): loads each active plugin's renderer
 * entry (after the main process has already activated its main entry),
 * hands it a `DreyPluginApi`, and fans the host's pushes (plugin events,
 * document changes, native-surface visibility) out to it.
 *
 * `loadAll()` runs from `provideAppInitializer`, gating Angular bootstrap:
 * settings-page and doc-kind registrations must be complete before the menus
 * derive their rows or session restore needs a plugin doc kind.
 *
 * Failure model: a plugin whose module fails to load or whose `activate`
 * throws is quarantined (`status: 'failed'` in the `plugins` signal, shown
 * in Settings) — the app and every other plugin continue.
 */
@Injectable({ providedIn: 'root' })
export class PluginHostService {
  private readonly loader = inject(PLUGIN_MODULE_LOADER);
  private readonly i18n = inject(I18nService);
  private readonly settingsPages = inject(SettingsCategoryRegistry);
  private readonly apiFactory = inject(PluginApiFactory);
  private readonly conversationParts = inject(ConversationPartsService);
  private readonly conversationTargets = inject(ConversationTargetsService);
  private readonly editor = inject(EditorService);
  private readonly panes = inject(PaneService);
  private readonly editTarget = inject(EditTargetService);
  private readonly overlay = inject(OverlayGuardService);
  private readonly layoutGesture = inject(LayoutGestureService);
  private readonly log = inject(LogService);
  private readonly widgets = inject(WidgetRegistryService);
  private readonly docKinds = inject(DocKindRegistry);
  private readonly unsavedTabs = inject(UnsavedTabsService);
  private readonly catalog = inject(PluginCatalogService);

  /** Every discovered plugin with its status (held by `PluginCatalogService`). */
  readonly plugins = this.catalog.plugins;
  /** True once `loadAll()` finished (successfully or not) — session restore waits for it. */
  readonly loaded = signal(false);

  private readonly activated = new Map<string, ActivatedRendererPlugin>();
  private readonly panelWiring = inject(PanelWiringService);
  private appVersion = '';
  private readonly presence = inject(PiaPresence);
  private readonly pia = new PiaSwitch({
    runs: (id) => this.activated.has(id),
    listed: () => this.listAnew(),
    start: (descriptor) => this.startLater(descriptor),
    startPanel: () => this.startConversationHost(),
    end: (id) => this.deactivate(id),
    failed: (error) => this.log.record('error', `Pia could not be switched: ${String(error)}`),
  });

  constructor() {
    // The single subscription to the fixed push channel, fanned out per
    // plugin. Optional-chained: a partial `dreyApi` stub (tests) without
    // these channels must not take the host down.
    window.dreyApi?.onPluginEvent?.((payload) =>
      this.handlePluginEvent(payload.pluginId, payload.event, payload.data),
    );

    // Settings → Panels and plugins switches a plugin off through the catalog (req-606).
    this.catalog.setStopHandler((id) => this.deactivate(id));

    this.synthesizeDocumentEvents();
    this.synthesizeVisibilityEvents();
    effect(() => {
      const on = this.presence.on();
      if (this.loaded()) {
        untracked(() => this.pia.follow(on));
      }
    });
  }

  /** What only the base's conversation host gets, never a plugin (review of req-945 B2). */
  private hostParts(): ConversationHostParts {
    const parts = this.conversationParts;
    return { strips: (place) => parts.strips(place), dictation: () => parts.dictation(), microphone: (open) => window.dreyApi.allowMicrophone(open), dialog: { open: modalOpen, onChange: onModalOpen }, partsOf: (target) => parts.partsOf(target), onChange: (listener) => parts.onChange(listener), targets: () => this.conversationTargets.targets() };
  }

  /**
   * D-293: the composer's drafts outlive the window in its storage, so words that wait for a conversation that went
   * away are not lost; main says which chat has read *Private* content, whose draft stays in memory (`DraftKeeper`).
   */
  private draftDisk(): DraftDisk | null {
    if (typeof localStorage === 'undefined') {
      return null;
    }
    return { storage: localStorage, privacyOf: async (target, chat) => parseConversationPrivacy(await window.dreyApi.conversationPrivacy(target, chat)) };
  }

  /** Loads + activates every enabled plugin's renderer entry. Runs once. */
  async loadAll(): Promise<void> {
    if (this.loaded()) {
      return;
    }
    const started = performance.now();
    let descriptors: PluginDescriptorForRenderer[];
    try {
      [descriptors, this.appVersion] = await Promise.all([window.dreyApi.listPlugins(), this.readAppVersion()]);
    } catch (error) {
      this.log.record('error', `plugin host: listPlugins failed: ${String(error)}`);
      this.loaded.set(true);
      return;
    }
    this.plugins.set(descriptors);
    for (const descriptor of descriptors) {
      if (descriptor.status === 'active' && descriptor.messages !== undefined) {
        this.i18n.facade.registerCatalog(descriptor.id, descriptor.messages);
      }
    }

    // Milestone 61: every `plugin://` module graph is FETCHED in parallel
    // — each import used to be a serial protocol round trip through the
    // main process, and ten of them gated Angular's first paint.
    // Activation itself stays sequential in descriptor order: widget,
    // settings-page and menu registrations must land deterministically.
    const loadable = descriptors.filter(
      (d) => d.status === 'active' && d.rendererUrl !== undefined,
    );
    const byId = new Map(await Promise.all(loadable.map(async (descriptor) => [descriptor.id, await this.fetchCode(descriptor.rendererUrl!)] as const)));
    // Search is the base's and always runs. It comes first, so no plugin can take the ids of its panel and commands.
    await this.activate(basePartDescriptor('search', 'Search'), { imported: { default: createSearchModule((work) => this.unsavedTabs.hold(work, this.i18n.t('search.replace_all'))) } });
    for (const descriptor of loadable) {
      await this.activate(descriptor, byId.get(descriptor.id)!);
      if (this.activated.has(descriptor.id)) {
        this.injectStyles(descriptor); // a plugin that failed draws nothing, and its rules would still hit the app
      }
    }
    // Before the conversation host, whose panel is titled with the name in force.
    this.i18n.settleNames((id) => this.activated.has(id));
    // req-945 B2: the base's conversation host runs unless Pia is switched off, after the plugins whose conversations it draws.
    if (descriptors.find(({ id }) => id === PIA_PLUGIN)?.status !== 'disabled') {
      await this.startConversationHost();
    }
    this.loaded.set(true);
    void this.settingsPages.lookForService(); // its page is there only while a plugin gives the service work
    this.log.record(
      'info',
      `[startup] renderer: ${loadable.length} plugin modules loaded+activated in ${Math.round(
        performance.now() - started,
      )}ms (${Math.round(performance.now())}ms since navigation start)`,
    );
  }

  /** Resolves once the window is as Pia's switch says. */
  piaSettled(): Promise<void> {
    return this.pia.settled();
  }

  private startConversationHost(): Promise<void> {
    return this.activate(CONVERSATION_HOST_DESCRIPTOR, { imported: { default: conversationHostModule(this.panelWiring, this.hostParts(), this.draftDisk()) } });
  }

  /** The plugins as main has them now. */
  private async listAnew(): Promise<readonly PluginDescriptorForRenderer[]> {
    const listed = await window.dreyApi.listPlugins();
    this.plugins.set(listed);
    return listed;
  }

  /** One plugin that main started while the window was open. */
  private async startLater(descriptor: PluginDescriptorForRenderer): Promise<void> {
    if (descriptor.messages !== undefined) {
      this.i18n.facade.registerCatalog(descriptor.id, descriptor.messages);
    }
    if (descriptor.rendererUrl === undefined) {
      return;
    }
    await this.activate(descriptor, await this.fetchCode(descriptor.rendererUrl));
    if (this.activated.has(descriptor.id)) {
      this.injectStyles(descriptor);
    }
  }

  /** Loads one plugin's code and notes how much of its start limit that took. */
  private async fetchCode(url: string): Promise<FetchedCode> {
    const began = performance.now();
    try {
      const imported = await startInTime(() => this.loader.load(url), PLUGIN_START_LIMIT_MS, () => undefined);
      return { imported, tookMs: performance.now() - began };
    } catch (loadError) {
      return { loadError };
    }
  }

  /** The version is a fact about Drey, not a condition of its plugins: without it they start all the same. */
  private async readAppVersion(): Promise<string> {
    try {
      return (await window.dreyApi.getAppInfo()).appVersion;
    } catch (error) {
      this.log.record('warn', `plugin host: the app version could not be read: ${String(error)}`);
      return '';
    }
  }

  /** The end of every window part, all at the same time. */
  async deactivateAll(): Promise<void> {
    await Promise.all([...this.activated.keys()].map((id) => this.deactivate(id)));
    for (const descriptor of this.plugins()) this.i18n.facade.unregisterCatalog(descriptor.id);
  }

  /**
   * One plugin's renderer teardown (req-606): every handed-out unsubscribe -- rail items,
   * panels, settings pages and cards, commands, status items, doc kinds, editor
   * extensions, menus -- then the module's `deactivate()`, waited for a short while, and its
   * stylesheets. Its main side keeps running until the next start (ADR-0044). Unknown ids are a no-op.
   */
  async deactivate(id: string): Promise<void> {
    const plugin = this.activated.get(id);
    if (plugin === undefined) {
      this.i18n.facade.unregisterCatalog(id);
      return;
    }
    this.activated.delete(id);
    plugin.registrations.end();
    const late = await endInTime(new Map([[id, () => this.runDeactivate(plugin)]]), PLUGIN_END_LIMIT_MS);
    if (late.length > 0) {
      this.log.record('warn', `plugin "${id}": its end was not waited for any longer`);
    }
    this.i18n.facade.unregisterCatalog(id);
    for (const link of Array.from(document.head.querySelectorAll<HTMLLinkElement>('link[data-drey-plugin]'))) {
      if (link.dataset['dreyPlugin'] === id) {
        link.remove();
      }
    }
  }

  private async runDeactivate(plugin: ActivatedRendererPlugin): Promise<void> {
    try {
      await plugin.module?.deactivate?.();
    } catch (error) {
      this.log.record('error', `plugin "${plugin.descriptor.id}" deactivate failed: ${String(error)}`);
    }
  }

  // -- activation ----------------------------------------------------------

  /**
   * Activates one plugin from an already-fetched module (milestone 61
   * prefetch) — `fetched.imported` is the module namespace, or
   * `fetched.loadError` carries the failed import for the quarantine path.
   */
  private async activate(
    descriptor: PluginDescriptorForRenderer,
    fetched: FetchedCode,
  ): Promise<void> {
    const plugin: ActivatedRendererPlugin = {
      descriptor,
      module: null,
      registrations: new PluginRegistrations(
        (letGo) => this.guarded(letGo, `${descriptor.id} disposable`),
        () => this.log.record('warn', `plugin "${descriptor.id}" registered something after its end; it was taken back`),
      ),
      documentListeners: new Set(),
      backendListeners: new Map<string, Set<(data: unknown) => void>>(),
      visibilityListeners: new Set<(hidden: boolean) => void>(),
    };
    this.activated.set(descriptor.id, plugin);

    const api = this.apiFactory.create(descriptor, {
      appVersion: this.appVersion,
      addDocumentListener: (listener) => {
        plugin.documentListeners.add(listener);
        return () => plugin.documentListeners.delete(listener);
      },
      addBackendListener: (event, listener) => {
        const listeners = plugin.backendListeners.get(event) ?? new Set();
        listeners.add(listener);
        plugin.backendListeners.set(event, listeners);
        return () => listeners.delete(listener);
      },
      addVisibilityListener: (listener) => {
        plugin.visibilityListeners.add(listener);
        return () => plugin.visibilityListeners.delete(listener);
      },
    }, plugin.registrations);

    try {
      if (fetched.loadError !== undefined) {
        throw fetched.loadError;
      }
      const module = moduleDefault(fetched.imported) as Partial<PluginRendererModule> | null;
      if (module === null || typeof module !== 'object' || typeof module.activate !== 'function') {
        throw new Error('renderer entry has no default-exported activate()');
      }
      const started = (plugin.module = module as PluginRendererModule);
      await startInTime(async () => started.activate(api), PLUGIN_START_LIMIT_MS, (error) => void this.startedTooLate(plugin, error), fetched.tookMs);
    } catch (error) {
      // Quarantine: run whatever it registered, then flip the status so
      // Settings shows why. Everything else keeps running.
      plugin.registrations.end();
      this.activated.delete(descriptor.id);
      this.i18n.facade.unregisterCatalog(descriptor.id);
      this.plugins.update((list) =>
        list.map((p) => (p.id === descriptor.id ? { ...p, status: 'failed' as const, error: String(error) } : p)),
      );
      this.log.record('error', `plugin "${descriptor.id}" renderer activation failed: ${String(error)}`);
    }
  }

  /** The start of a plugin Drey went on without came to its end after all: it is ended, so nothing of it runs half. */
  private async startedTooLate(plugin: ActivatedRendererPlugin, error?: unknown): Promise<void> {
    this.log.record('warn', `plugin "${plugin.descriptor.id}" ended its start too late${error === undefined ? '' : ` (${String(error)})`}; it stays off until the next start`);
    await this.runDeactivate(plugin);
  }

  private injectStyles(descriptor: PluginDescriptorForRenderer): void {
    for (const css of descriptor.css ?? []) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = `plugin://${descriptor.id}/${css}`;
      link.dataset['dreyPlugin'] = descriptor.id;
      document.head.appendChild(link);
    }
  }

  // -- event fan-out -------------------------------------------------------

  /** Routes one `plugin:event` push to the owning plugin's listeners. */
  private handlePluginEvent(pluginId: string, event: string, data: unknown): void {
    const listeners = this.activated.get(pluginId)?.backendListeners.get(event);
    if (listeners === undefined) {
      return;
    }
    // The shell can't track plugin state, so a plugin main's push is also
    // the refresh signal for whatever its doc-kind slots answer from it
    // (the browser's favicon / status line ride its `event` pushes) -- same
    // tick the document events use.
    this.docKinds.bump();
    for (const listener of [...listeners]) {
      this.guarded(() => listener(data), `${pluginId} event "${event}" listener`);
    }
  }

  // -- synthesized host events ----------------------------------------------

  /**
   * Document events from the `EditorService` signal graph. One effect per
   * event kind; each fires only when its own value changed.
   * `buffer-changed` is debounced per path — per-keystroke plugin callbacks
   * would make every plugin a perf hazard (ADR-0044).
   */
  private synthesizeDocumentEvents(): void {
    let lastPath = this.editor.activePath();
    let lastDirty: boolean | null = null;
    let lastPathsKey = this.pathKey();
    const bufferTimers = new Map<string, number>();

    // Event `path` is the BARE vault-relative path — the same identity
    // `documents.active().path`, `get()` and `list()` hand out. (It used to
    // be the internal `vaultId::path` doc key, so every plugin comparing it
    // against `active().path` silently never matched — a multi-vault
    // regression that left the Tasks panel blind to buffer edits.)
    const barePath = (key: string): { path: string; vaultId: string | null } =>
      this.editor.docFor(key) !== null
        ? { path: this.editor.docFor(key)!.path, vaultId: this.editor.docFor(key)!.vaultId }
        : { path: key, vaultId: null };

    effect(() => {
      const key = this.editor.activePath();
      if (key !== lastPath) {
        lastPath = key;
        const id = key === null ? null : barePath(key);
        this.emitDocumentEvent({ type: 'active-changed', path: id?.path ?? null, vaultId: id?.vaultId ?? null });
      }
      const pathsKey = this.pathKey();
      if (pathsKey !== lastPathsKey) {
        lastPathsKey = pathsKey;
        this.emitDocumentEvent({ type: 'docs-changed' });
      }
    });

    // SDK 1.129 (req-763): the focus document is the middle of the band -- the active document -- whichever
    // column has the caret; with nothing on the band, the caret's document.
    let lastFocus = lastPath;
    effect(() => {
      const key = this.panes.middlePath() ?? this.editor.activePath();
      if (key !== lastFocus) {
        lastFocus = key;
        const id = key === null ? null : barePath(key);
        this.emitDocumentEvent({ type: 'focus-changed', path: id?.path ?? null, vaultId: id?.vaultId ?? null });
      }
    });

    effect(() => {
      const key = this.editor.activePath();
      const content = this.editor.bufferContent();
      if (key === null) {
        return;
      }
      window.clearTimeout(bufferTimers.get(key));
      bufferTimers.set(
        key,
        window.setTimeout(() => {
          bufferTimers.delete(key);
          const id = barePath(key);
          this.emitDocumentEvent({ type: 'buffer-changed', path: id.path, vaultId: id.vaultId, content });
        }, BUFFER_DEBOUNCE_MS),
      );
    });

    effect(() => {
      const key = this.editor.activePath();
      const dirty = this.editor.isDirty();
      if (key !== null && dirty !== lastDirty) {
        lastDirty = dirty;
        const id = barePath(key);
        this.emitDocumentEvent({ type: 'dirty-changed', path: id.path, vaultId: id.vaultId, dirty });
      }
    });

    // req-490: the edit target's selection, coalesced; an unchanged text fires nothing.
    let selectionTimer: number | undefined;
    let lastSelection: string | null = null;
    effect(() => {
      this.editTarget.selectionTick();
      window.clearTimeout(selectionTimer);
      selectionTimer = window.setTimeout(() => {
        const selection = selectedIn(this.editTarget.view);
        const key = selection === null ? null : `${selection.from}:${selection.to}:${selection.text}`;
        if (key !== lastSelection) {
          lastSelection = key;
          this.emitDocumentEvent({ type: 'selection-changed', selection });
        }
      }, SELECTION_DEBOUNCE_MS);
    });
  }

  private pathKey(): string {
    return this.editor
      .openDocs()
      .map((d) => d.path)
      .join('\n');
  }

  /** "Native surfaces must hide" — an overlay up or a layout gesture in flight. */
  private synthesizeVisibilityEvents(): void {
    let last: boolean | null = null;
    effect(() => {
      const hidden = this.overlay.suppressed() || this.layoutGesture.active();
      if (hidden !== last) {
        last = hidden;
        for (const plugin of this.activated.values()) {
          for (const listener of [...plugin.visibilityListeners]) {
            this.guarded(() => listener(hidden), 'visibility listener');
          }
        }
      }
    });
  }

  private emitDocumentEvent(event: DocumentChangeEvent): void {
    // Plugins react to this event -- their widgets/statuses may change, so
    // give the dock's header statuses a refresh signal (they read plain
    // plugin state, nothing the shell could otherwise track). Doc-kind tabs
    // are the same: their favicon/statusText answers re-read on the tick.
    this.widgets.bumpStatusTick();
    this.docKinds.bump();
    for (const plugin of this.activated.values()) {
      for (const listener of [...plugin.documentListeners]) {
        this.guarded(() => listener(event), 'document listener');
      }
    }
  }

  /** A plugin listener runs untracked: what it reads must never re-run the host effect that called it. */
  private guarded(fn: () => void, what: string): void {
    try {
      untracked(fn);
    } catch (error) {
      this.log.record('error', `plugin ${what} failed: ${String(error)}`);
    }
  }
}
