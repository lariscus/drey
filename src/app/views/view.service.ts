import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import type { Unsubscribe, ViewPresetLayout } from '../../../shared/plugin-api/renderer';
import { DEFAULT_VIEW_ID, PaneService } from '../panes';
import { EditorService } from '../services/editor.service';
import { HomeViewRouter } from '../services/home-view-router.service';
import { LogService } from '../services/log.service';
import type { IconName } from '../icons/icon';
import { LayoutResolver } from './layout-resolver';
import { PluginViewRegistry, type PluginViewEntry } from './plugin-views';
import type { LayoutSource, TabOpener } from './view-layout';

export type { TabOpener };

/** One view: a named, saved layout (ADR-0089). */
export interface ViewDef {
  readonly id: string;
  readonly label: string;
  /** Built-in views (Notes) and plugin presets cannot be renamed or deleted by the user. */
  readonly builtin: boolean;
  /** The plugin that registered this view as a preset (SDK 1.39); absent for Notes and user views. */
  readonly pluginId?: string;
  /** A plugin view's glyph on its tab (SDK 1.124, req-745); absent for every other view. */
  readonly icon?: IconName;
  /** A plugin view in the whole space (SDK 1.124): the plugin draws it, the docks and the document area stand behind it. */
  readonly space?: true;
}

/** A plugin's view with a `preset` (`ui.registerView`); without a layout it stands on the frame's. */
export interface PluginPresetView {
  readonly id: string;
  readonly label: string;
  readonly layout?: ViewPresetLayout;
}

/** The name field of "Save current layout as a view…" / "Rename view…". */
export interface ViewNamePrompt {
  readonly mode: 'new' | 'rename';
  readonly viewId: string | null;
  readonly initial: string;
}

const KEY = 'drey.views';
const NOTES: ViewDef = { id: DEFAULT_VIEW_ID, label: 'Notes', builtin: true };

/**
 * The list of views and which one is active (ADR-0089). A view is a saved
 * layout: `DockService` holds its dock state, `PaneService` its pane tree
 * and tabs -- this service only names them, switches them together, through
 * the resolver, and answers "which views show this document". Documents
 * stay global in `OpenDocsStore` (one document, one buffer); a view owns
 * placements only.
 *
 * Notes is today's layout and always exists. Further views come from
 * "Save current layout as a view…" and from plugin presets (SDK 1.39,
 * `registerPreset`): the order is Notes, presets, user views. Only the user
 * views are listed in `localStorage['drey.views']` (small per-machine window
 * state, like the dock layout); a preset comes back from its plugin at every
 * start, and its layout waits in the dock/pane slots under its id.
 *
 * A view's layout is saved only by "Save view" (D-6): the resolver keeps the
 * saved layout per view (`localStorage['drey.views.saved']`, one store per
 * workspace, as the docks); everything
 * the user does afterwards -- a panel resize, a tab opened, a ticket
 * selected -- changes the working layout only, which `modified` reports and
 * "Revert view" drops. The working layout still rides the session restore
 * like open tabs do; it is never the saved one.
 */
@Injectable({ providedIn: 'root' })
export class ViewService {
  /** Every layout of a view is laid out through the resolver (req-743); this service never seeds, resets or restores one itself. */
  private readonly layouts = inject(LayoutResolver);
  private readonly panes = inject(PaneService);
  private readonly editor = inject(EditorService);
  private readonly homeViews = inject(HomeViewRouter);
  private readonly log = inject(LogService);
  private readonly pluginViews = inject(PluginViewRegistry);

  /** False while the stored list is missing or damaged: then nothing says which views were deleted. */
  private listRead = false;
  private readonly user = signal<readonly ViewDef[]>(this.read());
  private readonly presets = signal<readonly (ViewDef & { readonly preset: PluginPresetView; readonly opener?: TabOpener })[]>([]);

  /** The views flagged by their plugin (`ViewHandle.setBadge`): a dot on the switcher's tab. */
  private readonly badges = signal<Readonly<Record<string, true>>>({});
  /** Notes, the presets, the plugin views (SDK 1.124, in their order), the owner's views. */
  readonly views = computed<readonly ViewDef[]>(() => [NOTES, ...this.presets(), ...this.pluginViews.views().map(pluginViewDef), ...this.user()]);
  private readonly _activeId = signal<string>(DEFAULT_VIEW_ID);
  readonly activeId = this._activeId.asReadonly();
  readonly active = computed<ViewDef>(
    () => this.views().find((v) => v.id === this._activeId()) ?? NOTES,
  );
  /** True while a plugin view in the whole space is open (SDK 1.124): the dock toggles are disabled. */
  readonly wholeSpace = computed<boolean>(() => this.active().space === true);
  /** True from start until `settleStartup` while the stored active view might be a preset not yet registered. */
  private unsettled = false;

  /** True while the active view's working layout differs from its saved one (D-6). */
  readonly modified = computed<boolean>(() => this.layouts.modified(this._activeId()));

  /** The name field's request, shown by the title bar; null while closed. */
  readonly prompt = signal<ViewNamePrompt | null>(null);
  /** Counts the requests to open the views menu from elsewhere (the menu bar's *Views*); the title bar's switcher answers. */
  readonly menuRequests = signal(0);

  private readonly activeListeners = new Set<() => void>();

  constructor() {
    effect(() => {
      this._activeId();
      untracked(() => {
        for (const listener of [...this.activeListeners]) {
          listener();
        }
      });
    });
    // The dock layout remembers its own active view; a view that was
    // deleted since (or a damaged list) falls back to Notes.
    const stored = this.layouts.storedActiveView();
    if (this.views().some((v) => v.id === stored)) {
      this._activeId.set(stored);
      this.panes.setActiveViewId(stored);
    } else if (stored !== DEFAULT_VIEW_ID && !stored.startsWith('view-')) {
      // Possibly a plugin preset: its plugin registers it a moment from now.
      // `settleStartup` decides once the plugins are loaded.
      this._activeId.set(stored);
      this.panes.setActiveViewId(stored);
      this.unsettled = true;
    } else {
      this.layouts.show(DEFAULT_VIEW_ID, null);
      this.panes.setActiveViewId(DEFAULT_VIEW_ID);
    }
    // The list is one for all workspaces, the layouts are not: those of a view deleted in another workspace go here.
    this.layouts.forgetGone((id) => this.isDeleted(id));
    this.homeViews.attach((id) => this.switchTo(id));
  }

  /**
   * Called once the plugins have registered their presets (before the
   * session is restored): an active view that still does not exist -- its
   * plugin was disabled since -- falls back to Notes. Its saved layout is
   * kept in case the plugin comes back.
   */
  settleStartup(): void {
    if (!this.unsettled) {
      return;
    }
    this.unsettled = false;
    if (!this.views().some((v) => v.id === this._activeId())) {
      this.layouts.show(DEFAULT_VIEW_ID, null);
      this._activeId.set(DEFAULT_VIEW_ID);
    }
  }

  /** Fires when the active view changes (SDK 1.46, `ui.onActiveViewChange`). */
  onActiveChange(listener: () => void): Unsubscribe {
    this.activeListeners.add(listener);
    return () => this.activeListeners.delete(listener);
  }

  /** True for a view of the owner's that is not in the list any more: it was deleted while another workspace was open. */
  private isDeleted(id: string): boolean {
    return this.listRead && id.startsWith('view-') && !this.user().some((v) => v.id === id);
  }

  // --- plugin presets (SDK 1.39) ---------------------------------------------

  /**
   * A plugin's view preset joins the switcher after Notes. A taken id is
   * refused (logged). The preset's first layout is applied when the view is
   * first shown, not now: its panels may belong to plugins that register
   * after this one. Disposing removes the view; if it was active the owner
   * lands in Notes.
   */
  registerPreset(pluginId: string, preset: PluginPresetView, opener?: TabOpener): Unsubscribe {
    const id = preset.id.trim();
    const label = preset.label.trim();
    if (id === '' || label === '' || this.views().some((v) => v.id === id)) {
      this.log.record('warn', `view preset "${preset.id}" of plugin "${pluginId}" refused: empty or taken id`);
      return () => undefined;
    }
    const entry = {
      id,
      label,
      builtin: true,
      pluginId,
      preset,
      ...(opener !== undefined ? { opener } : {}),
    };
    this.presets.update((list) => [...list, entry]);
    this.layouts.declareOnFrame(id, preset.layout?.frame === true, preset.layout?.open);
    return () => {
      if (this._activeId() === id) {
        this.switchTo(DEFAULT_VIEW_ID);
      }
      this.presets.update((list) => list.filter((p) => p !== entry));
      this.setBadgeState(id, false);
    };
  }

  /** The menu bar's *Views* entry: asks the title bar to open its views menu. */
  requestMenu(): void {
    this.menuRequests.update((n) => n + 1);
  }

  /** True while the plugin behind view `id` flags it. */
  badge(id: string): boolean {
    return this.badges()[id] === true;
  }

  /** `ViewHandle.setBadge`: only the plugin that registered the preset or the view may flag it. */
  setBadge(pluginId: string, id: string, on: boolean): void {
    const entry = this.presets().find((p) => p.id === id) ?? this.pluginViews.get(id);
    if (entry === undefined || entry.pluginId !== pluginId) {
      this.log.record('warn', `the dot of view "${id}" by plugin "${pluginId}" ignored: not one of its views`);
      return;
    }
    this.setBadgeState(id, on);
  }

  private setBadgeState(id: string, on: boolean): void {
    this.badges.update((all) => {
      if ((all[id] === true) === on) {
        return all;
      }
      const { [id]: _was, ...rest } = all;
      return on ? { ...rest, [id]: true } : rest;
    });
  }

  /**
   * Where the layout of view `id` comes from when it has none of its own:
   * its plugin preset's (SDK 1.39), with the host's opener for its tabs;
   * none for Notes, a user view, and a preset that declares no layout --
   * the frame's is theirs.
   */
  sourceOf(id: string): LayoutSource | null {
    const view = this.pluginViews.get(id);
    if (view !== undefined) {
      // A plugin view on the frame hands in a description, validated whole, its strips exactly its panels
      // (SDK 1.124); one in the whole space stands on the frame's layout, behind the plugin's own.
      const place = view.place;
      return place.kind === 'frame' ? { kind: 'description', layout: place.layout, opener: place.opener, files: place.files, exact: true } : null;
    }
    const entry = this.presets().find((p) => p.id === id);
    if (entry === undefined || entry.preset.layout === undefined) {
      return null;
    }
    return { kind: 'preset', layout: entry.preset.layout, ...(entry.opener !== undefined ? { opener: entry.opener } : {}) };
  }

  /** Switches the whole workspace: docks and panes together, through the resolver. */
  switchTo(id: string): void {
    if (id === this._activeId() || !this.views().some((v) => v.id === id)) {
      return;
    }
    this.showFrom(id, this.sourceOf(id));
  }

  /** Makes `id` the active view, laid out from `source` when it has no layout of its own yet. */
  private showFrom(id: string, source: LayoutSource | null): void {
    this.layouts.show(id, source);
    this._activeId.set(id);
    // The preset's own tabs first: they are part of the layout a first
    // showing adopts as saved, so a view never opens "modified" (req-297).
    // A plugin view's vault files are read first; the layout is adopted once they are in.
    const opening = this.layouts.openDocuments(id, source);
    if (opening instanceof Promise) {
      void opening.then(() => {
        // Another view may be showing by now: this one adopts when it is shown again.
        if (this._activeId() === id) {
          this.layouts.adopt(id);
        }
      });
    } else {
      this.layouts.adopt(id);
    }
  }

  /** `Ctrl+1`…`Ctrl+9`: the view at 0-based `index`; a missing one does nothing. */
  switchToIndex(index: number): void {
    const view = this.views()[index];
    if (view !== undefined) {
      this.switchTo(view.id);
    }
  }

  /** The "Switch view" command: the next view, wrapping around. */
  switchToNext(): void {
    const views = this.views();
    if (views.length < 2) {
      return;
    }
    const at = views.findIndex((v) => v.id === this._activeId());
    this.switchTo(views[(at + 1) % views.length].id);
  }

  /**
   * View -> "Reset layout" (`layout.reset`, req-297): the active view back
   * to its own default -- a preset view to its preset layout, re-seeded,
   * its own tabs opened; Notes and user views to the base defaults. Docked
   * editor panes go back to the centre. Like any other change it alters the
   * working layout only: "Save layout" keeps it, "Reset to saved layout"
   * still returns to the saved one (D-6). No tab is closed.
   */
  resetActive(): void {
    const id = this._activeId();
    this.layouts.reset(id, this.sourceOf(id));
  }

  // --- saved layouts (D-6) ---------------------------------------------------

  /**
   * Once the session is restored: the active view's layout, as it stands,
   * is its saved one when it has none yet (a first start, or one that
   * predates saved layouts). Other views adopt theirs when first shown.
   */
  adoptBaselines(): void {
    this.layouts.adopt(this._activeId());
  }

  /** "Save view": the working layout of the active view becomes its saved one. */
  saveActive(): void {
    this.layouts.save(this._activeId());
  }

  /**
   * "Revert view": the active view goes back to its saved layout. A tab
   * opened since that no other view shows is closed (asking about unsaved
   * changes; a cancelled prompt keeps it in this view).
   */
  async revertActive(): Promise<void> {
    const id = this._activeId();
    if (this.layouts.saved(id) === undefined) {
      return;
    }
    const before = this.panes.tabsOfView(id);
    const open = new Set(this.editor.openDocs().map((d) => d.key));
    this.layouts.revert(id, (path) => open.has(path));
    for (const key of before) {
      if (this.panes.viewsHolding(key).length === 0 && !(await this.editor.closeTab(key))) {
        this.panes.showInView(id, key);
      }
    }
  }

  // --- the name field ------------------------------------------------------

  openSavePrompt(): void {
    this.prompt.set({ mode: 'new', viewId: null, initial: '' });
  }

  openRenamePrompt(id: string): void {
    const view = this.views().find((v) => v.id === id);
    if (view !== undefined && !view.builtin) {
      this.prompt.set({ mode: 'rename', viewId: id, initial: view.label });
    }
  }

  cancelPrompt(): void {
    this.prompt.set(null);
  }

  /** Applies the name field; an empty or already used name keeps the field open. */
  commitPrompt(value: string): boolean {
    const request = this.prompt();
    const label = value.trim();
    if (request === null || label === '' || this.labelTaken(label, request.viewId)) {
      return false;
    }
    if (request.mode === 'new') {
      this.saveCurrentAs(label);
    } else if (request.viewId !== null) {
      this.rename(request.viewId, label);
    }
    this.prompt.set(null);
    return true;
  }

  /** True when another view already carries `label` (case-insensitive). */
  labelTaken(label: string, exceptId: string | null = null): boolean {
    const wanted = label.trim().toLowerCase();
    return this.views().some((v) => v.id !== exceptId && v.label.toLowerCase() === wanted);
  }

  // --- the list --------------------------------------------------------------

  /**
   * "Save current layout as a view…": the new view starts as a copy of the
   * active one -- the same docks, panes and tabs (documents are shared, not
   * copied) -- and becomes the active view.
   */
  saveCurrentAs(label: string): string {
    const id = `view-${Date.now().toString(36)}-${this.views().length}`;
    this.layouts.copyActiveTo(id);
    this.user.update((views) => [...views, { id, label: label.trim(), builtin: false }]);
    this.persist();
    this.switchTo(id);
    return id;
  }

  /**
   * A view a model proposed and the owner kept (req-746, `ViewProposals`): a user view like one
   * *New view from this layout* makes -- named, renamable, deletable, listed after the others and
   * opened at once -- but laid out from `source`, a description, instead of copied from the active
   * view. From its first showing its layout is its own, as any user view's is.
   */
  addDescribed(label: string, source: LayoutSource): string {
    const id = `view-${Date.now().toString(36)}-${this.views().length}`;
    this.user.update((views) => [...views, { id, label: label.trim(), builtin: false }]);
    this.persist();
    this.showFrom(id, source);
    return id;
  }

  rename(id: string, label: string): void {
    this.user.update((views) => views.map((v) => (v.id === id ? { ...v, label: label.trim() } : v)));
    this.persist();
  }

  /**
   * Deletes a user view. A document that only this view held is closed
   * (asking about unsaved changes); one the user keeps open instead moves
   * to Notes -- a document held by no view cannot be open.
   */
  async remove(id: string): Promise<void> {
    const view = this.user().find((v) => v.id === id);
    if (view === undefined) {
      return;
    }
    if (this._activeId() === id) {
      this.switchTo(DEFAULT_VIEW_ID);
    }
    for (const key of this.panes.tabsOfView(id)) {
      if (this.panes.viewsHolding(key).length === 1) {
        const closed = await this.editor.closeTab(key);
        if (!closed) {
          this.panes.showInView(DEFAULT_VIEW_ID, key);
        }
      }
    }
    this.layouts.forget(id);
    this.user.update((views) => views.filter((v) => v.id !== id));
    this.persist();
  }

  // --- tabs belong to views ---------------------------------------------------

  /** The views that show the tab `key`. */
  viewsOfTab(key: string): string[] {
    return this.panes.viewsHolding(key);
  }

  /**
   * "Show this tab in": ticks or unticks `viewId` for the tab. The last
   * view cannot be unticked -- that is "Close".
   */
  toggleTabIn(key: string, viewId: string): void {
    const holding = this.panes.viewsHolding(key);
    if (holding.includes(viewId)) {
      if (holding.length > 1) {
        this.panes.hideInView(viewId, key);
      }
    } else {
      this.panes.showInView(viewId, key);
    }
  }

  private persist(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify({ views: this.user() }));
    } catch {
      // Storage disabled: the views last for this session.
    }
  }

  private read(): readonly ViewDef[] {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const saved = JSON.parse(raw) as { views?: unknown };
        if (Array.isArray(saved.views)) {
          this.listRead = true;
          const user = saved.views.filter(
            (v): v is { id: string; label: string } =>
              typeof v === 'object' &&
              v !== null &&
              typeof (v as { id?: unknown }).id === 'string' &&
              typeof (v as { label?: unknown }).label === 'string' &&
              (v as { id: string }).id !== DEFAULT_VIEW_ID,
          );
          return user.map((v) => ({ id: v.id, label: v.label, builtin: false }));
        }
      }
    } catch {
      // A damaged list: no user views.
    }
    return [];
  }
}

/** A plugin view as the title bar lists it (SDK 1.124): its glyph on the tab; never renamed, never deleted. */
function pluginViewDef(entry: PluginViewEntry): ViewDef {
  return {
    id: entry.id,
    label: entry.label,
    builtin: true,
    pluginId: entry.pluginId,
    icon: entry.icon,
    ...(entry.place.kind === 'space' ? { space: true as const } : {}),
  };
}
