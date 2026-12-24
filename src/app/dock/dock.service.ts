import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import type { ResizeSide } from '../../../shared/ipc-api';
import type { ViewPresetLayout } from '../../../shared/plugin-api/renderer';
import type { ViewLayoutDescription } from '../views';
import { endDragChrome, moveDragChrome, startDragChrome } from '../dnd';
import { PaneService } from '../panes';
import { LayoutGestureService } from '../services/layout-gesture.service';
import { SettingsService } from '../services/settings.service';
import { WorkspaceService } from '../workspace';
import {
  BOTTOM_MIN_PX,
  BOTTOM_PANEL_MIN_PX,
  SIDE_MIN_PX,
  bottomRoom,
  closedForRoom,
  fitBottomHeight,
  fitSideWidths,
  rowCapacity,
  shownInRow,
  sideRoom,
  DOCK_DIVIDER_PX,
  SIDE_DOCKS,
  type DockLayoutSize,
  type SideDock,
  type SideWidths,
} from './dock-fit';
import { planSideWidths } from './dock-fold';
import { WidgetId, type WidgetDescriptor } from './widget-registry';
import { WidgetRegistryService } from './widget-registry.service';
import { migrateWidgetAliases } from './widget-aliases';
import { UnloadedPanels, insertInOrder } from './unloaded-panels';
import { panelIdOfKey, panelTabKey } from '../../../shared/panel-tab-key';
import { FRAME_REVISION, reframeWorkingLayouts } from './frame-migration';
import { FrameViews } from './frame-views';
import { NOTES_LAYOUT, notesPlacement } from './notes-layout';
import { BASE_SIZES, FRAME_LAYOUT, frameLists, onTheFrame, presetDescription, type RegionLists } from './preset-description';

/**
 * A dockable widget id. Kept as an alias for continuity -- the registry
 * (`widget-registry.ts`) is now the source of truth, so this is an open
 * string rather than the old closed union.
 *
 * @deprecated use `WidgetId`
 */
export type PanelId = WidgetId;

/**
 * The three docks. `left` / `right` are vertical columns beside the
 * editor; `bottom` is a band under it (the old fixed "Add entry" strip,
 * now a real dock). Panels stack vertically in the side docks; the bottom
 * dock lays its open panels side by side in a row (req-744).
 */
export type DockSide = 'left' | 'right' | 'bottom';

/**
 * What a dock-header drag is carrying: a widget id (panel drag)
 * or a docked editor pane (the editor band's drag).
 */
export type DockDragPayload = WidgetId | { readonly kind: 'editor'; readonly paneId: string };

/** The docks, plus the centre column -- an editor drag's "back to the editor area" target. */
export type DockDropTarget = DockSide | 'center';

const DOCK_SIDES: readonly DockSide[] = ['left', 'right', 'bottom'];

/** The two column docks -- the ones that can be folded away as a whole (`dock-fit.ts`). */
export type { SideDock };

/** Persisted layout state (DESIGN.md "Datenmodell", minus the transient drag fields). */
export interface DockState {
  dock: Record<DockSide, WidgetId[]>;
  /** `flex-grow` weight per open panel. */
  flexes: Record<WidgetId, number>;
  /**
   * `true` = shown in its dock, `false` = closed: only its icon in the
   * dock's strip (this used to mean "collapsed to
   * its header", so a stored layout carries over unchanged).
   */
  open: Record<WidgetId, boolean>;
  /**
   * Panels folded to their header (board 9a's chevron): open, their strip
   * icon stays on, the body is hidden. Holds only the folded ones, so an
   * unfolded layout is the empty record and a layout stored before this
   * state compares equal to it.
   */
  collapsed: Record<WidgetId, boolean>;
  leftW: number;
  rightW: number;
  /** Height of the bottom dock band. */
  bottomH: number;
  /**
   * Side docks folded away as a whole (the titlebar toggles). Panels keep
   * their slots, flexes and open state underneath.
   */
  /** Docks folded away as a whole: the side docks (View menu, title bar) and, since req-459, the bottom dock (title bar). */
  foldedSides: DockSide[];
}

/** A dock's own minimum is `SIDE_MIN_PX` / `BOTTOM_MIN_PX` (`dock-fit.ts`). It has no maximum: the editor's minimum is the limit. */
function clampBottomHeight(px: number): number {
  return Math.max(BOTTOM_MIN_PX, Math.round(px));
}

/** A dock layout as a plain value: what a view's "Save view" keeps (ADR-0089, D-6). */
export type DockLayout = DockState;

function layoutOf({ dock, flexes, open, collapsed, leftW, rightW, bottomH, foldedSides }: DockState): DockLayout {
  return { dock, flexes, open, collapsed, leftW, rightW, bottomH, foldedSides };
}

/** `collapsed` without `id`: revealing a panel always shows its body. */
function withoutCollapsed(collapsed: Record<WidgetId, boolean>, id: WidgetId): Record<WidgetId, boolean> {
  if (!collapsed[id]) {
    return collapsed;
  }
  const { [id]: _unfolded, ...rest } = collapsed;
  return rest;
}

/** Shallow, order-sensitive array equality. */
function sameList(a: readonly WidgetId[], b: readonly WidgetId[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** The bottom dock a stored layout names, whatever shape the blob has. */
function storedBottom(stored: Partial<DockState>): WidgetId[] {
  const bottom: unknown = stored?.dock?.bottom;
  return Array.isArray(bottom) ? bottom : [];
}

/** What the window does with a side dock the fold rule would fold (req-742); see `DockService.away`. */
type DockAway = Partial<Record<SideDock, 'held' | 'folded'>>;

/** Whether two `away` records say the same of every side dock. */
function sameAway(a: DockAway, b: DockAway): boolean {
  return SIDE_DOCKS.every((side) => (a[side] ?? null) === (b[side] ?? null));
}

/**
 * The dock the frame names `id` in, for a layout of the frame's views: undefined for a panel it does not
 * name and for any other layout -- that panel goes to its descriptor's dock (D-171).
 */
function dockOnFrame(id: WidgetId, frame: RegionLists | undefined): DockSide | undefined {
  return frame === undefined ? undefined : DOCK_SIDES.find((side) => (frame[side] ?? []).includes(id));
}

/**
 * Owns the dock layout: which widget sits in which dock and in what order,
 * each one's height weight and whether it is open or closed to its strip
 * icon, and the two dock widths. Persisted synchronously to `localStorage` (per-machine
 * window chrome, not note data -- same reasoning as `LayoutService`), one
 * layout per workspace, read back before first paint so the layout doesn't jump.
 *
 * It also runs the live drag / splitter / dock-edge resize gestures. Those
 * need `window`-level move/up listeners (the pointer leaves the 7px strip
 * or the header reorders under it mid-drag) and element rects, so the
 * mechanics live here rather than in the components -- `Dock` / `PanelFrame`
 * just register their host elements and call `startPanelDrag` etc. Ported
 * from the design prototype (`handoff/Drey App v3.dc.html`).
 */
@Injectable({ providedIn: 'root' })
export class DockService {
  private static readonly DEFAULT_VIEW = 'notes';
  private static readonly MIN_PANEL_PX = 40;
  /** Extra slack, in px, when deciding a pointer is "over" a dock. */
  private static readonly DOCK_TOLERANCE = 12;

  private readonly settings = inject(SettingsService);
  private readonly layoutGesture = inject(LayoutGestureService);
  private readonly registry = inject(WidgetRegistryService);
  /** Owns the editor band's side + height -- a read-only consumer here. */
  private readonly panes = inject(PaneService);
  /** `drey.dock:<workspace>`, or `drey.dock` for plain vaults. */
  private readonly key = inject(WorkspaceService).layoutKey('drey.dock');
  /**
   * Views (ADR-0089): `state` is the ACTIVE view's layout; every other
   * view's layout waits here, not reactive (nothing renders it). Persisted
   * together under one key.
   */
  private slots: Record<string, DockState> = {};
  /** The plugin views whose strips hold exactly the panels they name (req-745): view id → those panels. */
  private confines: ReadonlyMap<string, ReadonlySet<WidgetId>> = new Map();
  /**
   * The active view's layout as stored. Plugin panels register after the
   * layout is read, so `merge` does not know them yet; when one arrives it
   * takes its place, its weight and its state from here.
   */
  private storedActive: Partial<DockState> | null = null;
  /** The panels the active view's layout names and no plugin offers now; written with it, so their places outlast that. */
  private readonly unloaded = new UnloadedPanels();
  /** The views on the frame; a plugin's view says so when it is registered. */
  readonly frameViews = new FrameViews(localStorage);
  private readonly _activeView = signal<string>(DockService.DEFAULT_VIEW);
  readonly activeViewId = this._activeView.asReadonly();
  private readonly state = signal<DockState>(this.read());

  /** What is being dragged by a dock header: a widget or an editor pane, else null. */
  readonly dragging = signal<DockDragPayload | null>(null);
  /** True while any panel is being dragged -- docks use it to show themselves as drop targets. */
  readonly dragActive = computed(() => this.dragging() !== null);
  /** Where the drag would drop it right now (`'center'` only for editor drags). */
  readonly dropDock = signal<DockDropTarget | null>(null);
  readonly dropIndex = signal<number | null>(null);
  /** True while a splitter or dock-edge is being dragged. */
  readonly resizing = signal(false);
  /**
   * The size of the row the docks share with the editor area, measured by
   * `App`. Null until measured: nothing is fitted then.
   */
  private readonly layoutSize = signal<DockLayoutSize | null>(null);
  /**
   * Which edge of the window the owner drags, as main reports it at every step of a resize
   * (req-742); `none` when the system resized the window. The dock on that side stays while
   * the one opposite gives way.
   */
  private readonly resizeSide = signal<ResizeSide>('none');
  /**
   * What the window does with a side dock the rule would fold (req-742). Not stored, and
   * forgotten by a view switch, a revert or a reset:
   * - `held` -- the rule would fold it, but the window did not get narrower since it was open:
   *   the side he drags changed, or the layout changed by hand. It keeps its width until the
   *   window narrows or is wide enough for it again.
   * - `folded` -- folded by a step that narrowed the window, until the rule has room for it.
   */
  private readonly away = signal<DockAway>({});
  /** The side docks the rule could draw at its last look: the ones `away` may hold open. */
  private readonly candidates = signal<readonly SideDock[]>([]);
  /**
   * Side docks the owner opened over the rule (req-742): by the title bar's toggle, or with a
   * panel he revealed or dropped into one the window had folded. Drawn at their width -- fitted
   * as before the rule where the editor would lose its minimum -- until the window is wide
   * enough for the dock at its size, or he folds it by hand. Not stored either.
   */
  private readonly overRule = signal<readonly SideDock[]>([]);
  /**
   * The side docks as drawn: by the fold rule (`dock-fold.ts`) once the row is measured, at
   * their stored widths before.
   */
  private readonly shownSides = computed<SideWidths>(() => {
    const stored = this.storedSides(this.state());
    const size = this.layoutSize();
    if (size === null) {
      return stored;
    }
    const plan = planSideWidths(stored, size.width, this.resizeSide());
    const away = this.away();
    const pinned = this.overRule();
    let overRule = false;
    const drawn = (side: SideDock): number | null => {
      const width = stored[side];
      if (width === null || away[side] === 'folded') {
        return null;
      }
      // Held open, or opened over the rule: at its own width, whatever the rule would leave it.
      if (away[side] === 'held' || (plan[side] !== width && pinned.includes(side))) {
        overRule = true;
        return width;
      }
      return plan[side];
    };
    const widths = { left: drawn('left'), right: drawn('right') };
    // Then the docks are fitted as before the rule: the editor keeps its minimum.
    return overRule
      ? fitSideWidths(widths, sideRoom(size.width, (widths.left === null ? 0 : 1) + (widths.right === null ? 0 : 1)), SIDE_MIN_PX)
      : widths;
  });

  /**
   * The panel the user last interacted with: focus moved into it or a pointer
   * went down inside it. Its header controls stay visible while it is the active
   * one (board 9a amended, req-163); the editor or anything outside every panel
   * clears it.
   */
  readonly activePanel = signal<WidgetId | null>(null);

  /**
   * The panel maximized over the centre column (SDK 1.101, req-601b), or null. Not persisted: a
   * restart, a view switch or a move out of the bottom dock restores it.
   */
  private readonly maximizedId = signal<WidgetId | null>(null);
  /** True while a bottom-dock panel covers the editor area (the editor stays mounted under it). */
  readonly bottomMaximized = computed(() => {
    const id = this.maximizedId();
    const s = this.state();
    return (
      id !== null &&
      s.dock.bottom.includes(id) &&
      !s.foldedSides.includes('bottom') &&
      (s.open[id] === true || s.dock.bottom.length === 1) &&
      !this.squeezed().has(id) &&
      s.collapsed[id] !== true
    );
  });
  private readonly maximizedListeners = new Set<() => void>();

  /** Host elements, registered by the components, for hit-testing during a drag. */
  private readonly panelEls = new Map<WidgetId, HTMLElement>();
  /** The strip buttons, for the drop slot while the pointer is over a dock's strip. */
  private readonly stripEls = new Map<WidgetId, HTMLElement>();
  private readonly dockEls = new Map<DockSide, HTMLElement>();

  constructor() {
    if (typeof document !== 'undefined') {
      // A click in a panel that opens a document moves the focus into the editor by itself: the panel stays
      // the active one until he presses or types elsewhere (D-316).
      let pressed = false;
      document.addEventListener('pointerdown', (event) => {
        pressed = true;
        this.activateAt(event.target);
      }, true);
      document.addEventListener('keydown', (event) => {
        pressed = false;
        this.activateAt(event.target);
      }, true);
      document.addEventListener('focusin', (event) => {
        if (!pressed || this.panelAt(event.target) !== null) {
          this.activateAt(event.target);
        }
      }, true);
    }
    if (typeof window !== 'undefined') {
      // A pointerup lost outside the window (Alt-Tab mid-drag, a devtools
      // pause) would otherwise leave `document.body` unselectable with the
      // grab cursor stuck -- and the drag listeners attached. Abort on blur.
      window.addEventListener('blur', () => {
        if (this.headerPress) {
          window.removeEventListener('mousemove', this.onHeaderPressMove);
          window.removeEventListener('mouseup', this.onHeaderPressUp);
          this.headerPress = null;
        }
        if (this.dragging() !== null || this.resizing()) {
          this.onDragEnd();
          this.resizing.set(false);
          this.setGlobalGesture(null);
        }
      });
    }

    // A maximized panel that left the bottom dock, was closed or folded is restored for good; the
    // listeners hear every change (SDK 1.101).
    effect(() => {
      const shown = this.bottomMaximized();
      untracked(() => {
        if (!shown && this.maximizedId() !== null) {
          this.maximizedId.set(null);
        }
        for (const listener of [...this.maximizedListeners]) {
          listener();
        }
      });
    });

    // Mirror "a dock resize / panel drag is in flight" into the shared
    // layout-gesture flag so an in-editor browser view hides for it
    // (ADR-0042).
    effect(() => this.layoutGesture.set('dock', this.resizing() || this.dragActive()));

    // Settings -> Widgets: fold the "disabled" set into the layout whenever
    // it changes (persisted config, so this fires on Save and on load).
    //
    // Both effects write `state` (via `patch`, whose `persist` also reads
    // it), so each body runs untracked: only the inputs named here may
    // re-trigger it. Tracking `state` made the two effects re-fire each
    // other forever (see `absorbRegistry`).
    effect(() => {
      const disabled = this.settings.widgetsDisabled();
      untracked(() => this.reconcileEnabled(disabled));
    });

    // The registry is runtime (ADR-0044): a plugin widget could register
    // after this service was first injected. Whatever the construction
    // order, converge: every registered widget gets a dock slot and
    // default flex/open values.
    effect(() => {
      const widgets = this.registry.widgets();
      const disabled = this.settings.widgetsDisabled();
      untracked(() => this.absorbRegistry(widgets, disabled));
    });
  }

  /**
   * Adds dock-list slots + default flex/open for widgets the state doesn't
   * know yet. A widget disabled in Settings gets its defaults but no slot --
   * `reconcileEnabled` strips those, so placing one here would undo it and
   * the two would fight indefinitely.
   */
  private absorbRegistry(widgets: readonly WidgetDescriptor[], disabled: ReadonlySet<string>): void {
    this.migrateStoredAliases();
    const registered = new Set<WidgetId>(widgets.map((w) => w.id));
    if (DOCK_SIDES.some((side) => this.state().dock[side].some((id) => !registered.has(id)))) {
      this.unloaded.take(this.layout(), registered);
    }
    this.patch((s) => {
      // A panel whose widget left the registry (its plugin switched off, req-606) leaves the docks.
      const keep = (list: readonly WidgetId[]): WidgetId[] => list.filter((id) => registered.has(id));
      const dock = {
        left: keep(s.dock.left),
        right: keep(s.dock.right),
        bottom: keep(s.dock.bottom),
      };
      const flexes = { ...s.flexes };
      const open = { ...s.open };
      const collapsed = { ...s.collapsed };
      // The stored layout may name a replaced panel's old ids (SDK 1.54 `aliases`).
      const stored =
        this.storedActive === null
          ? null
          : migrateWidgetAliases(this.storedActive, this.registry.aliasTable());
      let changed =
        dock.left.length !== s.dock.left.length ||
        dock.right.length !== s.dock.right.length ||
        dock.bottom.length !== s.dock.bottom.length;
      let folds = false;
      for (const w of widgets) {
        // Whether this view's layout heard of the panel: one it did not hear of returns to the place the stored
        // layout keeps for it (D-185).
        const known = s.open[w.id] !== undefined;
        const kept = this.unloaded.of(w.id) ?? stored;
        const placed =
          dock.left.includes(w.id) || dock.right.includes(w.id) || dock.bottom.includes(w.id);
        if (flexes[w.id] === undefined) {
          const flex = kept?.flexes?.[w.id];
          flexes[w.id] = typeof flex === 'number' && Number.isFinite(flex) ? flex : w.defaultFlex;
          changed = true;
        }
        // A fresh install (no stored layout): a panel the Notes layout names follows it (req-425).
        const notes = kept === null ? notesPlacement(w.id) : null;
        if (open[w.id] === undefined) {
          const wasOpen = kept?.open?.[w.id];
          open[w.id] = typeof wasOpen === 'boolean' ? wasOpen : (notes?.open ?? w.defaultOpen);
          if (kept?.collapsed?.[w.id] === true || notes?.collapsed === true) {
            collapsed[w.id] = true;
          }
          changed = true;
        }
        if (!placed && !disabled.has(w.id) && this.admits(this._activeView(), w.id)) {
          // On a fresh install the Notes layout says where (req-425); in a stored layout of one of the frame's
          // views the frame does (D-171).
          const side = notes?.side ?? dockOnFrame(w.id, this.frame()) ?? w.defaultDock;
          const arrival = this.emptyBand(dock.bottom, s.foldedSides) && !this.returnsToBand(w.id, known);
          this.place(dock, w.id, side, this.frameList(side));
          // Read after `place`: the stored layout may keep the panel in a side dock, where nothing folds.
          folds ||= arrival && dock.bottom.length === 1;
          changed = true;
        }
      }
      this.unloaded.placed(registered);
      return changed
        ? { ...s, dock, flexes, open, collapsed, ...(folds ? { foldedSides: [...s.foldedSides, 'bottom'] } : {}) }
        : s;
    });
  }

  /**
   * True while a view of the frame is showing and its bottom dock is empty and not folded: a panel that takes its
   * place there folds it. A view of the frame has no bottom band (D-185) -- a panel of a plugin switched on later,
   * or one enabled again, waits there until the owner opens the dock; in a view of his own it arrives as it always
   * did. Read before the panel is placed; whether it then went to that dock is the caller's to see, for the stored
   * layout may keep it in a side dock. `withArrival` is the rule for a layout read from the store.
   */
  private emptyBand(drawn: readonly WidgetId[], folded: readonly DockSide[]): boolean {
    return this.frameViews.has(this._activeView()) && drawn.length === 0 && !folded.includes('bottom');
  }

  /**
   * True for a panel this view's layout does not know yet whose place the stored layout names in its bottom dock
   * (D-185): it returns to where the layout keeps it, folded or not, and is no arrival.
   */
  private returnsToBand(id: WidgetId, known: boolean): boolean {
    return !known && (this.unloaded.sideOf(id) === 'bottom' || (this.storedActive !== null && storedBottom(this.storedActive).includes(id)));
  }

  /**
   * A panel that replaced others (SDK 1.54 `aliases`) renames their ids in
   * every view's stored layout, once; the result is written back.
   */
  private migrateStoredAliases(): void {
    const aliases = this.registry.aliasTable();
    if (aliases.size === 0) {
      return;
    }
    let changed = this.unloaded.rename(aliases);
    if (this.storedActive !== null) {
      const next = migrateWidgetAliases(this.storedActive, aliases);
      changed ||= next !== this.storedActive;
      this.storedActive = next;
    }
    for (const [view, layout] of Object.entries(this.slots)) {
      const next = migrateWidgetAliases(layout, aliases) as DockState;
      if (next !== layout) {
        this.slots = { ...this.slots, [view]: next };
        changed = true;
      }
    }
    if (changed) {
      this.persist();
    }
  }

  /**
   * Puts `id` where the stored layout had it, else into `fallback` -- at the frame's slot with `frame`, else
   * at the registry's.
   */
  private place(lists: Record<DockSide, WidgetId[]>, id: WidgetId, fallback: DockSide, frame?: readonly WidgetId[]): void {
    const layout = this.unloaded.of(id) ?? this.storedActive;
    const stored = layout === null ? undefined : migrateWidgetAliases(layout, this.registry.aliasTable()).dock;
    const side = stored && DOCK_SIDES.find((d) => stored[d]?.includes(id));
    if (!stored || !side) {
      lists[fallback].splice(this.orderedInsertIndex(fallback, id, lists[fallback], frame), 0, id);
      return;
    }
    insertInOrder(lists[side], id, stored[side]);
  }

  readonly leftIds = computed(() => this.state().dock.left);  readonly rightIds = computed(() => this.state().dock.right);
  readonly bottomIds = computed(() => this.state().dock.bottom);
  readonly hasLeft = computed(() => this.state().dock.left.length > 0);
  readonly hasRight = computed(() => this.state().dock.right.length > 0);
  readonly hasBottom = computed(() => this.state().dock.bottom.length > 0);

  idsFor(side: DockSide): WidgetId[] {
    return this.state().dock[side];
  }

  sideOf(id: WidgetId): DockSide | null {
    const { dock } = this.state();
    return DOCK_SIDES.find((side) => dock[side].includes(id)) ?? null;
  }

  /**
   * The width the bottom dock's row has: the row of the docks and the editor, less the side docks drawn
   * with their seams (the bottom dock lies under the centre column). Null until the row is measured.
   */
  private readonly bottomWidth = computed<number | null>(() => {
    const size = this.layoutSize();
    if (size === null) {
      return null;
    }
    const sides = this.shownSides();
    const taken = (w: number | null): number => (w === null ? 0 : w + DOCK_DIVIDER_PX);
    return Math.max(0, size.width - taken(sides.left) - taken(sides.right));
  });

  /** How many panels the bottom dock's row holds at the least width (`BOTTOM_PANEL_MIN_PX`) in this window. */
  readonly rowCapacity = computed(() => rowCapacity(this.bottomWidth()));

  /**
   * The bottom dock's panels that are open in the layout but do not fit the row now: the window narrowed
   * (req-744). They are drawn closed to their icons, the rightmost first, and not stored -- they come
   * back by themselves when the row has room again, as a side dock does (req-742).
   */
  private readonly squeezed = computed<ReadonlySet<WidgetId>>(() => {
    const s = this.state();
    const open = s.dock.bottom.filter((id) => s.open[id]);
    const shown = shownInRow(open, this.rowCapacity());
    return shown.length === open.length ? new Set<WidgetId>() : new Set(open.filter((id) => !shown.includes(id)));
  });

  /** True while a panel is closed: present in its dock's icon strip only -- or squeezed out of the bottom row, or standing on the band as a tab (req-853). */
  closed(id: WidgetId): boolean {
    return (!this.state().open[id] && !this.soloBottom(id)) || this.squeezed().has(id) || this.onBand(id);
  }

  /**
   * The panels standing on the band as a tab (req-853): a tab `panel://<id>` in the active view's panes. Such a
   * panel is open in that one place: its dock draws it closed, and its strip icon brings the tab forward.
   */
  private readonly bandPanels = computed<ReadonlySet<WidgetId>>(() => {
    const ids = new Set<WidgetId>();
    for (const paneId of this.panes.paneIds()) {
      for (const key of this.panes.pane(paneId)?.tabs ?? []) {
        const id = panelIdOfKey(key);
        if (id !== null) {
          ids.add(id);
        }
      }
    }
    return ids;
  });

  /** True while panel `id` stands on the band as a tab (req-853). */
  onBand(id: WidgetId): boolean {
    return this.bandPanels().has(id);
  }

  /** Gives panel `id`'s tab the caret, pulled to the middle only when it is out of view (D-216); false when it stands in no tab. */
  private revealTab(id: WidgetId): boolean {
    const key = panelTabKey(id);
    const paneId = this.panes.paneIdFor(key);
    if (paneId === null) {
      return false;
    }
    this.panes.show(paneId, key);
    return true;
  }

  /**
   * True while a panel is on screen: open in a dock that is not folded away (D-184). What the View
   * menu's check mark says, and what `toggle` turns around.
   */
  shown(id: WidgetId): boolean {
    const side = this.sideOf(id);
    return side !== null && !this.closed(id) && !this.sideFolded(side);
  }

  /**
   * `s` with room made for `keep`, a panel of the bottom dock just opened: while the row holds fewer panels
   * than are open, the open one farthest to the right closes to its icon (req-744). Any other layout is `s`.
   */
  private withRoomFor(s: DockState, keep: WidgetId): DockState {
    if (!s.dock.bottom.includes(keep) || !s.open[keep]) {
      return s;
    }
    const shut = closedForRoom(s.dock.bottom.filter((id) => s.open[id]), keep, this.rowCapacity());
    return shut.length === 0 ? s : { ...s, open: { ...s.open, ...Object.fromEntries(shut.map((id) => [id, false])) } };
  }

  /**
   * True for the only panel of the bottom dock (board 7e): that dock draws
   * no icon strip, so its one panel has nothing to be closed into and is
   * always shown (the header's chevron folds it instead).
   */
  soloBottom(id: WidgetId): boolean {
    const bottom = this.state().dock.bottom;
    return bottom.length === 1 && bottom[0] === id;
  }

  /** True while an open panel is folded to its header (the header's chevron). */
  collapsed(id: WidgetId): boolean {
    return this.state().collapsed[id] === true;
  }

  /** The header's chevron: fold an open panel to its header, or unfold it. */
  toggleCollapsed(id: WidgetId): void {
    this.patch((s) => ({
      ...s,
      collapsed: s.collapsed[id] ? withoutCollapsed(s.collapsed, id) : { ...s.collapsed, [id]: true },
    }));
  }

  /** True for a panel sized to its content rather than a `flex-grow` share. */
  contentHeight(id: WidgetId): boolean {
    return this.registry.descriptor(id)?.contentHeight ?? false;
  }

  /**
   * True when a dock shows no panel -- every one is closed, or the dock is
   * empty. The bottom dock then shrinks to its icon strip and its resize
   * splitter is hidden (nothing to size).
   */
  noneOpen(side: DockSide): boolean {
    const ids = this.state().dock[side];
    return ids.every((id) => this.closed(id));
  }

  /**
   * True when no panel of a dock shows a body: each one is closed or folded
   * to its header (the chevron). The bottom dock then takes only the height
   * its strip and headers need and hides its resize splitter (D-129); its
   * stored height comes back with the first unfolded panel.
   */
  noBodyShown(side: DockSide): boolean {
    const ids = this.state().dock[side];
    return ids.every((id) => this.closed(id) || this.collapsed(id));
  }

  flexOf(id: WidgetId): number {
    return this.state().flexes[id];
  }

  /** Column width for a side dock (not meaningful for `bottom` -- use `dockHeight`). */
  dockWidth(side: DockSide): number {
    return side === 'left' ? this.state().leftW : this.state().rightW;
  }

  /** Band height for the bottom dock. */
  dockHeight(): number {
    return this.state().bottomH;
  }

  /**
   * A side dock's width as drawn: the stored width, less whatever the fold rule
   * leaves it in this window (req-362, req-742). A dock that is not drawn --
   * folded by hand or by the window -- still names its stored width, the width
   * it takes as a drop target while a panel is dragged.
   */
  shownWidth(side: SideDock): number {
    return this.shownSides()[side] ?? this.dockWidth(side);
  }

  /** The bottom dock's height as drawn: the stored height fitted the same way. */
  shownHeight(): number {
    const size = this.layoutSize();
    const stored = this.state().bottomH;
    return size ? fitBottomHeight(stored, bottomRoom(size.height)) : stored;
  }

  /** The size of the docks-and-editor row as `App` measured it last; null until measured. What a model's proposal is clamped to (req-746). */
  rowSize(): DockLayoutSize | null {
    return this.layoutSize();
  }

  /**
   * `App` reports the size of the docks-and-editor row, on mount and on every window resize.
   * A row narrower than the last one folds what the fold rule folds (req-742); one measured
   * for the first time takes the rule as it stands.
   */
  setLayoutSize(size: DockLayoutSize | null): void {
    const before = this.layoutSize();
    this.layoutSize.set(size);
    this.settle(before === null || size === null || size.width < before.width);
  }

  /** `App` reports the edge of the window the owner drags, as main tells it at every step of a resize (req-742). */
  setResizeSide(side: ResizeSide): void {
    if (side === this.resizeSide()) {
      return;
    }
    this.resizeSide.set(side);
    this.settle(false);
  }

  /** The side docks the rule may draw, at their stored widths: one that holds a panel and is not folded away by hand; `null` for any other. */
  private storedSides(s: DockState): SideWidths {
    const drawn = (side: SideDock): number | null =>
      s.dock[side].length > 0 && !s.foldedSides.includes(side) ? (side === 'left' ? s.leftW : s.rightW) : null;
    return { left: drawn('left'), right: drawn('right') };
  }

  /** The fold rule for the layout `s` in a row `width` px wide. */
  private plan(s: DockState, width: number): SideWidths {
    return planSideWidths(this.storedSides(s), width, this.resizeSide());
  }

  /**
   * Brings `away` in line with the layout, the row's width and the dragged side. A step that
   * narrowed the window folds what the rule folds. Anything else -- a width that held or grew,
   * a change by hand, another edge dragged -- holds open a dock that was open, and unfolds what
   * the rule has room for again.
   */
  private refold(narrowed: boolean): void {
    const size = this.layoutSize();
    const before = this.away();
    const drawnBefore = this.candidates();
    const next: DockAway = {};
    const candidates: SideDock[] = [];
    if (size !== null) {
      const s = this.state();
      const stored = this.storedSides(s);
      const plan = this.plan(s, size.width);
      const pinned = this.overRule();
      for (const side of SIDE_DOCKS) {
        const width = stored[side];
        if (width === null) {
          continue;
        }
        candidates.push(side);
        // The rule draws it at its width, or it stands over the rule.
        if (plan[side] === width || pinned.includes(side)) {
          continue;
        }
        if (plan[side] === null) {
          // The rule folds it: on a step that narrowed the window, while it was folded, and for
          // a dock that was not there to be held. A dock that was open stays held otherwise.
          const held = !narrowed && before[side] !== 'folded' && (before[side] === 'held' || drawnBefore.includes(side));
          next[side] = held ? 'held' : 'folded';
        } else if (!narrowed && before[side] === 'held') {
          next[side] = 'held'; // the rule would squeeze it: it keeps its width until it fits
        }
        // Otherwise the rule draws it as it gives way, or brings it back.
      }
    }
    if (!sameAway(before, next)) {
      this.away.set(next);
    }
    if (!sameList(candidates, drawnBefore)) {
      this.candidates.set(candidates);
    }
  }

  /**
   * A dock opened over the rule is the rule's again once the window is wide enough for it at
   * its size, or he folded it by hand. Runs after every change of the layout, of the row's size
   * and of the dragged side.
   */
  private settle(narrowed: boolean): void {
    const s = this.state();
    const size = this.layoutSize();
    const stored = this.storedSides(s);
    const stale = this.overRule().filter(
      (side) => stored[side] === null || (size !== null && this.plan(s, size.width)[side] === stored[side]),
    );
    if (stale.length > 0) {
      this.overRule.update((pinned) => pinned.filter((side) => !stale.includes(side)));
    }
    this.refold(narrowed);
  }

  /**
   * Forgets what the window did to the side docks (req-742): a view switched to, reverted or
   * reset starts with the rule alone.
   */
  private forgetWindow(): void {
    this.overRule.set([]);
    this.settle(true);
  }

  /**
   * A side dock the owner shows by hand -- its toggle, a panel revealed in it, a panel dropped
   * into it -- stands over the rule where the window would fold it (req-742).
   */
  private reveal(side: SideDock): void {
    const s = this.state();
    const size = this.layoutSize();
    const stored = this.storedSides(s)[side];
    if (size === null || stored === null || this.plan(s, size.width)[side] !== null || this.overRule().includes(side)) {
      return;
    }
    this.overRule.update((pinned) => [...pinned, side]);
    this.refold(false);
  }

  private sideRoomFor(size: DockLayoutSize, sides: SideWidths): number {
    const drawn = (sides.left === null ? 0 : 1) + (sides.right === null ? 0 : 1);
    return sideRoom(size.width, drawn);
  }

  /** The widest `side` may be dragged: what the other dock and the editor's minimum leave. */
  private maxDockWidth(side: SideDock): number {
    const size = this.layoutSize();
    if (!size) {
      return Number.POSITIVE_INFINITY;
    }
    const shown = this.shownSides();
    const other = side === 'left' ? shown.right : shown.left;
    const sides: SideWidths = side === 'left' ? { left: 0, right: other } : { left: other, right: 0 };
    return this.sideRoomFor(size, sides) - (other ?? 0);
  }

  /**
   * True while a side dock is folded away as a whole -- by hand, or by the window (req-742,
   * `windowFolded`). A panel drag shows it regardless, so it stays a reachable drop target --
   * that is the caller's concern (`App`), not this flag's.
   */
  sideFolded(side: DockSide): boolean {
    return this.state().foldedSides.includes(side) || (side !== 'bottom' && this.windowFolded(side));
  }

  /**
   * True while the window folded a side dock (req-742): a narrower row left it under 260 px, or
   * the editor without its room. Not stored -- it comes back by itself when the window is wide
   * enough -- and its toggle in the title bar shows it folded and says why.
   */
  windowFolded(side: SideDock): boolean {
    return this.away()[side] === 'folded';
  }

  /**
   * The titlebar toggle / `dock.toggleLeft` + `dock.toggleRight`. A dock shown folds by hand and
   * stays folded; one folded by hand or by the window shows again -- over the rule where the
   * window would fold it (req-742).
   */
  toggleSide(side: SideDock): void {
    if (this.sideFolded(side)) {
      this.patch((s) => ({ ...s, foldedSides: s.foldedSides.filter((x) => x !== side) }));
      this.reveal(side);
      return;
    }
    this.patch((s) => ({ ...s, foldedSides: [...s.foldedSides, side] }));
  }

  /**
   * True while the bottom dock is drawn with a panel showing -- what the titlebar's bottom toggle
   * reads as "on" (req-459): the dock is not folded away and a panel is open (the only panel of the
   * dock counts as open: it has no strip to be closed into, `soloBottom`).
   */
  bottomOpen(): boolean {
    const s = this.state();
    return !s.foldedSides.includes('bottom') && s.dock.bottom.some((id) => s.open[id] || s.dock.bottom.length === 1);
  }

  /**
   * The titlebar's bottom toggle (req-434, req-459): folds the whole bottom dock away — panels, strip
   * and splitter, the open flags untouched, so showing it again brings back exactly what was there —
   * or shows it again; where nothing is open (every panel of a strip closed) it opens them all.
   * Folding is the dock's own, like a side dock's: it also works for the only panel of the dock,
   * which has no strip to be closed into.
   */
  toggleBottom(): void {
    this.patch((s) => {
      if (this.bottomOpen()) {
        return { ...s, foldedSides: [...s.foldedSides, 'bottom'] };
      }
      const foldedSides = s.foldedSides.filter((x) => x !== 'bottom');
      const showing = s.dock.bottom.some((id) => s.open[id] || s.dock.bottom.length === 1);
      if (showing) {
        return { ...s, foldedSides };
      }
      const open = { ...s.open };
      for (const id of s.dock.bottom) {
        open[id] = true;
      }
      return { ...s, open, foldedSides };
    });
  }

  /**
   * Maximizes a bottom-dock panel over the centre column or restores it (SDK 1.101). Returns whether
   * `id` is maximized afterwards: false for a panel in a side dock, closed, folded, or in a folded
   * bottom dock.
   */
  setMaximized(id: WidgetId, maximized: boolean): boolean {
    if (!maximized) {
      if (this.maximizedId() === id) {
        this.maximizedId.set(null);
      }
      return false;
    }
    this.maximizedId.set(id);
    if (!this.bottomMaximized()) {
      this.maximizedId.set(null);
      return false;
    }
    return true;
  }

  /** True while `id` is the maximized panel. */
  isMaximized(id: WidgetId): boolean {
    return this.bottomMaximized() && this.maximizedId() === id;
  }

  /** Fires after a panel was maximized or restored, by a call or by the host. */
  onMaximizedChange(listener: () => void): () => void {
    this.maximizedListeners.add(listener);
    return () => this.maximizedListeners.delete(listener);
  }

  /** `folded` without the dock that holds `id` -- revealing a panel unfolds its dock. */
  private unfoldedFor(
    dock: Record<DockSide, WidgetId[]>,
    folded: DockSide[],
    id: WidgetId,
  ): DockSide[] {
    return folded.filter((side) => !dock[side].includes(id));
  }

  /**
   * The strip icon / View menu row / header menu's Close: show a panel that
   * is not on screen or take one off it (`shown`, D-184). Showing opens the
   * panel's body and unfolds its dock -- over the rule where the window had
   * folded it (req-742); closing the
   * last open panel of a side dock folds that dock away rather than leaving
   * an empty column (a dock holding an editor band stays). The only panel of
   * the bottom dock has no strip to close into (board 7e): hiding it folds
   * that dock, as the title bar's button does.
   */
  toggle(id: WidgetId): void {
    // req-853: a panel standing as a tab is open there; its strip icon brings the tab forward.
    if (this.onBand(id) && this.revealTab(id)) {
      return;
    }
    const home = this.sideOf(id);
    // A panel squeezed out of the bottom row shows as closed: its icon opens it (req-744).
    const opening = this.closed(id) || (home !== null && this.sideFolded(home));
    if (!opening && this.soloBottom(id)) {
      this.patch((s) => ({ ...s, foldedSides: [...s.foldedSides, 'bottom'] }));
      return;
    }
    this.patch((s) => {
      const open = { ...s.open, [id]: opening };
      const side = DOCK_SIDES.find((d) => s.dock[d].includes(id));
      let foldedSides = s.foldedSides;
      if (side !== undefined && open[id]) {
        // Opening a panel shows its dock — the bottom one included (req-459).
        foldedSides = foldedSides.filter((x) => x !== side);
      }
      if (
        (side === 'left' || side === 'right') &&
        !open[id] &&
        !foldedSides.includes(side) &&
        !s.dock[side].some((x) => open[x]) &&
        !this.panes.dockPane(side)
      ) {
        foldedSides = [...foldedSides, side];
      }
      return this.withRoomFor(
        { ...s, open, foldedSides, collapsed: open[id] ? withoutCollapsed(s.collapsed, id) : s.collapsed },
        id,
      );
    });
    if (opening) {
      this.revealSideOf(id);
    }
  }

  /** Open a panel and make sure it is docked and its dock unfolded -- over the rule where the window had folded it (req-742). */
  openAndExpand(id: WidgetId): void {
    // req-853: a panel standing as a tab is shown there, never opened a second time in its dock.
    if (this.onBand(id) && this.revealTab(id)) {
      return;
    }
    this.patch((s) => {
      const docked = DOCK_SIDES.some((side) => s.dock[side].includes(id));
      const dock = docked ? s.dock : this.withInserted(s.dock, id);
      const foldedSides = this.unfoldedFor(dock, s.foldedSides, id);
      if (s.open[id] && !s.collapsed[id] && docked && foldedSides.length === s.foldedSides.length && !this.squeezed().has(id)) {
        return s;
      }
      return this.withRoomFor(
        {
          ...s,
          dock,
          open: { ...s.open, [id]: true },
          collapsed: withoutCollapsed(s.collapsed, id),
          foldedSides,
        },
        id,
      );
    });
    this.revealSideOf(id);
  }

  /** `reveal` for the side dock that holds `id`, if it is in one. */
  private revealSideOf(id: WidgetId): void {
    const side = this.sideOf(id);
    if (side === 'left' || side === 'right') {
      this.reveal(side);
    }
  }

  /** A copy of `dock` with `id` inserted into its default dock at the ordered slot. */
  private withInserted(dock: Record<DockSide, WidgetId[]>, id: WidgetId): Record<DockSide, WidgetId[]> {
    const side = this.registry.descriptor(id)?.defaultDock ?? 'left';
    const lists: Record<DockSide, WidgetId[]> = {
      left: [...dock.left],
      right: [...dock.right],
      bottom: [...dock.bottom],
    };
    lists[side].splice(this.orderedInsertIndex(side, id, lists[side], this.frameList(side)), 0, id);
    return lists;
  }

  /** What a view without a description of its own opens with, and what a reset returns it to: the frame's own description (`FRAME_LAYOUT`). */
  private defaultState(): DockState {
    return this.describedState(FRAME_LAYOUT);
  }

  /** Every panel in its own descriptor's dock, open as it asks, the base's sizes: the base every layout is built on. */
  private registryDefaults(): DockState {
    const dock: Record<DockSide, WidgetId[]> = { left: [], right: [], bottom: [] };
    const flexes: Record<WidgetId, number> = {};
    const open: Record<WidgetId, boolean> = {};
    for (const w of this.registry.widgets()) {
      dock[w.defaultDock].push(w.id);
      flexes[w.id] = w.defaultFlex;
      open[w.id] = w.defaultOpen;
    }
    return {
      dock,
      flexes,
      open,
      collapsed: {},
      leftW: BASE_SIZES.leftW,
      rightW: BASE_SIZES.rightW,
      bottomH: BASE_SIZES.bottomH,
      foldedSides: [],
    };
  }

  /**
   * Where `id` slots into `current` (a live dock list) to keep the registry's
   * default order among the widgets already present -- used when a widget is
   * re-homed into a layout that is not one of the frame's. With `frame`, the
   * frame's list of that side (req-456, req-740, D-171): a panel the frame names
   * takes its place in the frame's order, and a panel it does not name stands
   * after the frame's panels, the registry's order among them. The same where
   * the panels arrive one by one (a fresh install, a plugin switched on later)
   * and where they are placed at once (a reset, a preset seeded, a view switched
   * to), so the strips of the frame's views come out alike whatever order the
   * plugins registered in.
   */
  private orderedInsertIndex(side: DockSide, id: WidgetId, current: readonly WidgetId[], frame?: readonly WidgetId[]): number {
    if (frame !== undefined) {
      const all = this.registry.widgets().map((w) => w.id);
      const at = frame.indexOf(id);
      const later = current.findIndex((x) =>
        at === -1 ? !frame.includes(x) && all.indexOf(x) > all.indexOf(id) : !frame.includes(x) || frame.indexOf(x) > at,
      );
      return later === -1 ? current.length : later;
    }
    const order = this.registry
      .widgets()
      .filter((w) => w.defaultDock === side)
      .map((w) => w.id);
    const target = order.indexOf(id);
    for (let i = 0; i < current.length; i++) {
      if (order.indexOf(current[i]) > target) {
        return i;
      }
    }
    return current.length;
  }

  /** The frame's lists when `view` is one of the frame's views; undefined for any other view. */
  private frameOf(view: string): RegionLists | undefined {
    return this.frameViews.has(view) ? this.withOwnPanels(NOTES_LAYOUT) : undefined;
  }

  /**
   * The frame's lists with the panels its views open themselves (`FrameViews.opens`) at the end of each one's own
   * dock, in the registry's order: the plugin's panel belongs to the strip, so it stands before every panel nobody
   * named and before one the owner moved over from the other strip.
   */
  private withOwnPanels(frame: RegionLists): RegionLists {
    const named = new Set([...(frame.left ?? []), ...(frame.right ?? []), ...(frame.bottom ?? [])]);
    const own = this.registry.widgets().filter((w) => this.frameViews.opens(w.id) && !named.has(w.id));
    const listOf = (side: DockSide): readonly string[] => [...(frame[side] ?? []), ...own.filter((w) => w.defaultDock === side).map((w) => w.id)];
    return { left: listOf('left'), right: listOf('right'), bottom: listOf('bottom') };
  }

  /**
   * The frame's lists while a panel is being placed into a layout of the frame's views: on a fresh install,
   * and in any view after a switch, where `storedActive` is null -- as since req-456 --, and in a stored
   * layout of one of the frame's views (D-171). Undefined in a stored layout of another view: there the
   * registry's rule stands.
   */
  private frame(): RegionLists | undefined {
    return this.storedActive === null || this.frameViews.has(this._activeView()) ? this.withOwnPanels(NOTES_LAYOUT) : undefined;
  }

  /** The frame's list of `side` while a panel is placed into a layout of the frame's views; see {@link frame}. */
  private frameList(side: DockSide): readonly WidgetId[] | undefined {
    return this.frame()?.[side] ?? [];
  }

  /**
   * A dock-edge drag. No upper limit of its own: it stops where the editor
   * area would fall under its minimum, and it never takes width from the
   * other side dock. The limit never takes from the stored width either: a
   * dock that gives way in this row (req-742) is not dragged back by a pull
   * outwards.
   */
  setDockWidth(side: DockSide, px: number): void {
    if (side === 'bottom') {
      return;
    }
    const widest = Math.max(this.dockWidth(side), this.maxDockWidth(side));
    const clamped = Math.max(SIDE_MIN_PX, Math.min(widest, Math.round(px)));
    this.patch((s) => (side === 'left' ? { ...s, leftW: clamped } : { ...s, rightW: clamped }));
  }

  setBottomHeight(px: number): void {
    const size = this.layoutSize();
    const max = size ? bottomRoom(size.height) : Number.POSITIVE_INFINITY;
    const clamped = clampBottomHeight(Math.min(max, px));
    this.patch((s) => ({ ...s, bottomH: clamped }));
  }

  /**
   * Makes `to` the active view: the current dock layout is parked, `to`'s
   * layout (the defaults for a view without one) is loaded and brought in
   * line with the registry and the disabled widgets.
   */
  switchView(to: string): void {
    const from = this._activeView();
    if (to === from) {
      return;
    }
    const next = this.slots[to] ?? this.defaultState();
    this.slots = { ...this.slots, [from]: this.layout() };
    delete this.slots[to];
    this.storedActive = null;
    this.unloaded.take(next, this.registry.allWidgetIds());
    this.state.set(this.confined(to, this.merge(this.defaultState(), next, this.frameOf(to))));
    this._activeView.set(to);
    this.forgetWindow();
    this.persist();
    this.reconcileEnabled(this.settings.widgetsDisabled());
  }

  /** The active view's dock layout as a plain value (what "Save view" keeps). */
  layout(): DockLayout {
    return this.unloaded.addTo(layoutOf(this.state()));
  }

  /** "Revert view": the active view's dock goes back to a layout taken with {@link layout}. */
  applyLayout(layout: DockLayout): void {
    this.storedActive = null;
    this.unloaded.take(layout, this.registry.allWidgetIds());
    this.state.set(this.confined(this._activeView(), this.merge(this.defaultState(), layout, this.frameOf(this._activeView()))));
    this.forgetWindow();
    this.persist();
    this.reconcileEnabled(this.settings.widgetsDisabled());
  }

  /** "Save current layout as a view": `id` starts as a copy of the active dock layout. */
  copyActiveTo(id: string): void {
    const s = this.layout();
    this.slots = {
      ...this.slots,
      [id]: { ...s, dock: { left: [...s.dock.left], right: [...s.dock.right], bottom: [...s.dock.bottom] } },
    };
    this.persist();
  }

  /** True when the dock already holds a layout for view `id` (the active one included). */
  hasView(id: string): boolean {
    return id === this._activeView() || id in this.slots;
  }

  /**
   * A view's first layout from a description (req-743): compiled into the
   * docks as the view's own. Does nothing when the view already has a
   * layout -- the owner's arrangement, his resizes with it, is the truth
   * from then on, whatever is declared. The resolver hands in what it
   * validated; a panel the registry does not know is skipped, as it always
   * was for a preset.
   */
  layOut(id: string, description: ViewLayoutDescription): void {
    if (this.hasView(id)) {
      return;
    }
    this.slots = { ...this.slots, [id]: this.confined(id, this.describedState(description)) };
    this.persist();
  }

  /**
   * A plugin view's strips hold exactly the panels it names (req-745): `panels`
   * are the only ones the docks of `view` may hold -- laid out, switched to, reverted, reset, or when a panel
   * is re-homed (a plugin switched on later, a panel enabled again in Settings). `null` lifts the confine.
   */
  confineView(view: string, panels: readonly string[] | null): void {
    const next = new Map(this.confines);
    if (panels === null) {
      next.delete(view);
    } else {
      next.set(view, new Set(panels));
    }
    this.confines = next;
    if (view !== this._activeView()) {
      return;
    }
    if (panels === null) {
      this.reconcileEnabled(this.settings.widgetsDisabled());
    } else {
      this.patch((s) => this.confined(view, s));
    }
  }

  /** True when `view` may hold panel `id` in its docks: every view may hold every panel, a confined one only its own. */
  private admits(view: string, id: WidgetId): boolean {
    return this.confines.get(view)?.has(id) ?? true;
  }

  /** `state` with every panel `view` may not hold taken out of its docks. */
  private confined(view: string, state: DockState): DockState {
    const allowed = this.confines.get(view);
    if (allowed === undefined) {
      return state;
    }
    const keep = (list: readonly WidgetId[]): WidgetId[] => list.filter((id) => allowed.has(id));
    const dock = { left: keep(state.dock.left), right: keep(state.dock.right), bottom: keep(state.dock.bottom) };
    const same = dock.left.length === state.dock.left.length && dock.right.length === state.dock.right.length && dock.bottom.length === state.dock.bottom.length;
    return same ? state : { ...state, dock };
  }

  /** The dock state a description lays out, on top of the base (`layOut`, `resetTo`, the frame's own default). */
  private describedState(description: ViewLayoutDescription): DockState {
    // A description declared on the frame is ordered by the frame: its panels in the frame's order, every other
    // panel after them, whatever order the plugins registered in (req-456, req-740, D-171). Another is not. On the
    // frame `open` may also name a panel the frame does not: the view's own.
    const lists: Record<DockSide, string[]> = {
      left: [...(description.left?.panels ?? [])],
      right: [...(description.right?.panels ?? [])],
      bottom: [...(description.bottom?.panels ?? [])],
    };
    const named = new Set<string>([...lists.left, ...lists.right, ...lists.bottom]);
    const shown = description.open === undefined ? named : new Set<string>(description.open);
    const open: Record<string, boolean> = {};
    for (const widgetId of this.registry.allWidgetIds()) {
      open[widgetId] = shown.has(widgetId) && (named.has(widgetId) || onTheFrame(description));
    }
    const frame = frameLists(description);
    const state = this.merge(this.registryDefaults(), {
      dock: lists,
      open,
      collapsed: Object.fromEntries((description.collapsed ?? []).map((id) => [id, true])),
      foldedSides: [...(description.folded ?? [])],
      ...(description.bottom !== undefined ? { bottomH: clampBottomHeight(description.bottom.size) } : {}),
      ...(description.left !== undefined ? { leftW: description.left.size } : {}),
      ...(description.right !== undefined ? { rightW: description.right.size } : {}),
    }, frame === undefined ? undefined : this.withOwnPanels(frame));
    // A layout that names the folded docks is taken at its word: no other folds because a panel arrives in it (`withArrival`).
    return description.folded === undefined ? state : { ...state, foldedSides: [...description.folded] };
  }

  /** The views that have a dock layout here, the active one included. */
  viewIds(): string[] {
    return [this._activeView(), ...Object.keys(this.slots)];
  }

  /** Forgets a deleted view's dock layout. */
  dropView(id: string): void {
    const { [id]: _gone, ...rest } = this.slots;
    this.slots = rest;
    this.persist();
  }

  /**
   * View -> "Reset layout": the ACTIVE view's dock back to its default
   * (req-297, ADR-0089) -- a preset view's own layout, given
   * as `preset`, re-seeded; the base defaults otherwise (Notes, user
   * views). A panel disabled in Settings stays out.
   */
  reset(preset?: ViewPresetLayout): void {
    this.resetTo(preset === undefined ? FRAME_LAYOUT : presetDescription(preset));
  }

  /** The active view's docks back to a description (req-743): what *Reset layout* hands the resolver's layout to, as {@link reset} does a preset's. */
  resetTo(description: ViewLayoutDescription): void {
    this.storedActive = null;
    this.unloaded.take(null, []);
    this.state.set(this.confined(this._activeView(), this.describedState(description)));
    this.forgetWindow();
    this.persist();
    this.reconcileEnabled(this.settings.widgetsDisabled());
  }

  /**
   * Settings -> Widgets: drop every disabled widget from the docks, and
   * re-home any widget that has been re-enabled and is now nowhere. Driven by an effect on `SettingsService.widgetsDisabled`
   * (persisted config -> fires on Save / on load); exposed for tests.
   */
  reconcileEnabled(disabled: ReadonlySet<string>): void {
    const s = this.state();
    const lists: Record<DockSide, WidgetId[]> = {
      left: s.dock.left.filter((id) => !disabled.has(id)),
      right: s.dock.right.filter((id) => !disabled.has(id)),
      bottom: s.dock.bottom.filter((id) => !disabled.has(id)),
    };
    const placed = new Set<WidgetId>([...lists.left, ...lists.right, ...lists.bottom]);
    let folds = false;
    for (const w of this.registry.widgets()) {
      if (!disabled.has(w.id) && !placed.has(w.id) && this.admits(this._activeView(), w.id)) {
        // A fresh install: a panel the Notes layout names goes where it puts it (req-425); a stored layout of
        // one of the frame's views: where the frame names it (D-171).
        const side = (this.storedActive === null ? notesPlacement(w.id)?.side : dockOnFrame(w.id, this.frame())) ?? w.defaultDock;
        const arrival = this.emptyBand(lists.bottom, s.foldedSides) && !this.returnsToBand(w.id, s.open[w.id] !== undefined);
        this.place(lists, w.id, side, this.frameList(side));
        folds ||= arrival && lists.bottom.length === 1;
      }
    }
    const same =
      sameList(lists.left, s.dock.left) &&
      sameList(lists.right, s.dock.right) &&
      sameList(lists.bottom, s.dock.bottom);
    if (!same || folds) {
      // A panel that arrived in the empty bottom dock of a view of the frame folds it (D-185).
      this.patch((cur) => (folds ? { ...cur, dock: lists, foldedSides: [...cur.foldedSides, 'bottom'] } : { ...cur, dock: lists }));
    }
  }

  /**
   * The first open, unfolded panel after `id` in the same dock, or null --
   * what a splitter connects to (a panel folded to its header has no height
   * to give or take).
   */
  nextOpenId(id: WidgetId): WidgetId | null {
    const side = this.sideOf(id);
    if (!side) {
      return null;
    }
    const ids = this.state().dock[side];
    for (let i = ids.indexOf(id) + 1; i < ids.length; i++) {
      if (!this.closed(ids[i]) && !this.state().collapsed[ids[i]]) {
        return ids[i];
      }
    }
    return null;
  }

  // ---- element registration (called from Dock / DockStrip / PanelFrame) ----

  /** Make the panel that contains `target` the active one; none when it is outside every panel. */
  activateAt(target: EventTarget | null): void {
    const found = this.panelAt(target);
    if (this.activePanel() !== found) {
      this.activePanel.set(found);
    }
  }

  /** The panel whose frame holds `target`, or null. */
  private panelAt(target: EventTarget | null): WidgetId | null {
    if (target instanceof Node) {
      for (const [id, el] of this.panelEls) {
        if (el.contains(target)) {
          return id;
        }
      }
    }
    return null;
  }

  registerPanelEl(id: WidgetId, el: HTMLElement): void {
    this.panelEls.set(id, el);
  }

  unregisterPanelEl(id: WidgetId, el: HTMLElement): void {
    if (this.panelEls.get(id) === el) {
      this.panelEls.delete(id);
    }
  }

  registerStripEl(id: WidgetId, el: HTMLElement): void {
    this.stripEls.set(id, el);
  }

  unregisterStripEl(id: WidgetId, el: HTMLElement): void {
    if (this.stripEls.get(id) === el) {
      this.stripEls.delete(id);
    }
  }

  registerDockEl(side: DockSide, el: HTMLElement): void {
    this.dockEls.set(side, el);
  }

  unregisterDockEl(side: DockSide, el: HTMLElement): void {
    if (this.dockEls.get(side) === el) {
      this.dockEls.delete(side);
    }
  }

  // ---- strip icon press: a click toggles, a drag moves. Panel header press: a drag moves ----

  /** In-flight header press, before it is promoted to a real drag. */
  private headerPress: {
    payload: DockDragPayload;
    title: string;
    startX: number;
    startY: number;
    promoted: boolean;
    /** Editor drags focus their pane on a plain click; widget presses toggle. */
    click: (payload: DockDragPayload) => void;
  } | null = null;
  private static readonly DRAG_THRESHOLD_PX = 4;

  /**
   * Mousedown on a panel's strip icon. A release before the pointer moves
   * `DRAG_THRESHOLD_PX` is treated as a click -> `toggle`; moving past it
   * promotes the gesture to a panel drag between docks.
   */
  beginStripPress(id: WidgetId, title: string, event: MouseEvent): void {
    this.beginPress(id, title, event, () => this.toggle(id));
  }

  /**
   * Mousedown on a panel header (board 9a): the whole header drags. A plain
   * click does nothing -- the chevron folds, the strip icon closes.
   */
  beginHeaderPress(id: WidgetId, title: string, event: MouseEvent): void {
    this.beginPress(id, title, event, () => undefined);
  }

  /** The header menu's "Move to … dock": `id` goes to the end of `side`. */
  moveToDock(id: WidgetId, side: DockSide): void {
    this.move(id, side, this.state().dock[side].length);
  }

  /**
   * Mousedown on the editor band's header. Same press-then-
   * promote recipe; a plain click just focuses the pane (a band does not
   * close), a drag moves the whole editor group to another dock or back
   * to the centre.
   */
  beginEditorBandPress(paneId: string, title: string, event: MouseEvent): void {
    this.beginPress(
      { kind: 'editor', paneId },
      title,
      event,
      (payload) => {
        if (payload !== null && typeof payload === 'object') {
          this.panes.focus(payload.paneId);
        }
      },
    );
  }

  private beginPress(
    payload: DockDragPayload,
    title: string,
    event: MouseEvent,
    click: (payload: DockDragPayload) => void,
  ): void {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    this.headerPress = { payload, title, startX: event.clientX, startY: event.clientY, promoted: false, click };
    window.addEventListener('mousemove', this.onHeaderPressMove);
    window.addEventListener('mouseup', this.onHeaderPressUp);
  }

  private readonly onHeaderPressMove = (event: MouseEvent): void => {
    const press = this.headerPress;
    if (!press || press.promoted) {
      return;
    }
    const moved = Math.hypot(event.clientX - press.startX, event.clientY - press.startY);
    if (moved < DockService.DRAG_THRESHOLD_PX) {
      return;
    }
    // Promote to a drag: hand off to the move/end listeners.
    press.promoted = true;
    window.removeEventListener('mousemove', this.onHeaderPressMove);
    this.dragging.set(press.payload);
    this.dropDock.set(null);
    this.dropIndex.set(null);
    // Shared with the tab drag: a full-viewport overlay that
    // owns the cursor and blocks hover/selection underneath, plus the
    // `.dock-drag-ghost` chip.
    startDragChrome({ ghostClass: 'dock-drag-ghost', ghostHtml: press.title });
    window.addEventListener('mousemove', this.onDragMove);
    window.addEventListener('mouseup', this.onDragEnd);
    this.onDragMove(event);
  };

  private readonly onHeaderPressUp = (): void => {
    window.removeEventListener('mousemove', this.onHeaderPressMove);
    window.removeEventListener('mouseup', this.onHeaderPressUp);
    const press = this.headerPress;
    this.headerPress = null;
    if (press && !press.promoted) {
      press.click(press.payload);
    }
  };

  private readonly onDragMove = (event: MouseEvent): void => {
    moveDragChrome(event.clientX, event.clientY);
    const payload = this.dragging();
    if (payload !== null && typeof payload === 'object') {
      this.onEditorDragMove(payload, event);
      return;
    }

    const left = this.dockEls.get('left')?.getBoundingClientRect();
    const right = this.dockEls.get('right')?.getBoundingClientRect();
    const bottom = this.dockEls.get('bottom')?.getBoundingClientRect();
    const t = DockService.DOCK_TOLERANCE;

    // A side dock wins while the pointer is horizontally over it; anything
    // in the lower band (past the bottom dock's top edge) that is not over a
    // side dock drops into the bottom dock -- same "whole region" leniency
    // the side docks already get, so every panel can reach every dock.
    const overLeft = !!left && event.clientX <= left.right + t;
    const overRight = !!right && event.clientX >= right.left - t;
    const inBottomBand = !!bottom && event.clientY >= bottom.top - t;

    let target: DockSide;
    if (inBottomBand && !overLeft && !overRight) {
      target = 'bottom';
    } else if (overLeft) {
      target = 'left';
    } else if (overRight) {
      target = 'right';
    } else if (inBottomBand) {
      target = 'bottom';
    } else {
      target = event.clientX < window.innerWidth / 2 ? 'left' : 'right';
    }

    const ids = this.state().dock[target];
    const index = this.stripSlot(ids, event) ?? this.stackSlot(ids, event, target === 'bottom');

    if (this.dropDock() !== target) {
      this.dropDock.set(target);
    }
    if (this.dropIndex() !== index) {
      this.dropIndex.set(index);
    }
  };

  /**
   * The drop slot while the pointer is over the dock's icon strip: by the
   * x-centres of the icons in the row under the pointer (a narrow dock
   * wraps its strip). Null when the pointer is not over the strip.
   */
  private stripSlot(ids: readonly WidgetId[], event: MouseEvent): number | null {
    let last = -1;
    for (let i = 0; i < ids.length; i++) {
      const rect = this.stripEls.get(ids[i])?.getBoundingClientRect();
      if (!rect || rect.height === 0 || event.clientY < rect.top || event.clientY > rect.bottom) {
        continue;
      }
      if (event.clientX < rect.left + rect.width / 2) {
        return i;
      }
      last = i;
    }
    return last === -1 ? null : last + 1;
  }

  /**
   * The drop slot over the panels: by the open panels' y-centres in a side dock's stack, by their x-centres
   * in the bottom dock's row (a closed one has no box).
   */
  private stackSlot(ids: readonly WidgetId[], event: MouseEvent, row: boolean): number {
    for (let i = 0; i < ids.length; i++) {
      const rect = this.panelEls.get(ids[i])?.getBoundingClientRect();
      if (!rect || rect.height === 0 || rect.width === 0) {
        continue;
      }
      if (row ? event.clientX < rect.left + rect.width / 2 : event.clientY < rect.top + rect.height / 2) {
        return i;
      }
    }
    return ids.length;
  }

  /**
   * The editor band's drag: the centre column is a target --
   * "not over any dock" is exactly the centre -- and a drag never shows a
   * widget drop-line (`dropIndex` stays null).
   */
  private readonly onEditorDragMove = (
    payload: { readonly kind: 'editor'; readonly paneId: string },
    event: MouseEvent,
  ): void => {
    const left = this.dockEls.get('left')?.getBoundingClientRect();
    const right = this.dockEls.get('right')?.getBoundingClientRect();
    const bottom = this.dockEls.get('bottom')?.getBoundingClientRect();
    const t = DockService.DOCK_TOLERANCE;

    const overLeft = !!left && event.clientX <= left.right + t;
    const overRight = !!right && event.clientX >= right.left - t;
    const inBottomBand = !!bottom && event.clientY >= bottom.top - t;

    let target: DockDropTarget;
    if (overLeft) {
      target = 'left';
    } else if (overRight) {
      target = 'right';
    } else if (inBottomBand) {
      target = 'bottom';
    } else {
      target = 'center';
    }

    if (this.dropDock() !== target) {
      this.dropDock.set(target);
    }
    if (this.dropIndex() !== null) {
      this.dropIndex.set(null);
    }
  };

  private readonly onDragEnd = (): void => {
    window.removeEventListener('mousemove', this.onDragMove);
    window.removeEventListener('mouseup', this.onDragEnd);
    endDragChrome();

    const payload = this.dragging();
    const target = this.dropDock();
    const index = this.dropIndex();
    this.dragging.set(null);
    this.dropDock.set(null);
    this.dropIndex.set(null);

    if (payload !== null && typeof payload === 'object') {
      // The editor band's drag: a dock takes the pane (an occupied dock's
      // occupant goes back to the centre, inside PaneService); the centre
      // takes it back into the split tree.
      if (target !== null) {
        if (target === 'center') {
          this.panes.reattachToCenter(payload.paneId);
        } else {
          this.panes.detachToDock(payload.paneId, target);
        }
      }
      return;
    }

    if (!payload || !target || target === 'center' || index === null) {
      return; // 'center' is never a widget target -- widget drags keep the screen-half fallback
    }
    this.move(payload, target, index);
  };

  /** Move `id` to `dock` so it lands at visual slot `index` (drop-line position). */
  move(id: WidgetId, dock: DockSide, index: number): void {
    this.patch((s) => {
      const from = s.dock[dock].slice(0, index).filter((x) => x !== id).length;
      const lists: Record<DockSide, WidgetId[]> = {
        left: s.dock.left.filter((x) => x !== id),
        right: s.dock.right.filter((x) => x !== id),
        bottom: s.dock.bottom.filter((x) => x !== id),
      };
      lists[dock].splice(from, 0, id);
      // A panel dropped into a full bottom row takes the place of the open one farthest to the right (req-744).
      return this.withRoomFor(
        {
          ...s,
          dock: lists,
          // A drop into a folded dock (shown for the drag) keeps it open.
          foldedSides: s.foldedSides.filter((x) => x !== dock),
        },
        id,
      );
    });
    // ... one the window folded too: it opens over the rule (req-742).
    this.revealSideOf(id);
  }

  // ---- splitter (height redistribution between two neighbours) ----

  startSplit(aId: WidgetId, bId: WidgetId, event: PointerEvent): void {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const a = this.panelEls.get(aId);
    const b = this.panelEls.get(bId);
    if (!a || !b) {
      return;
    }
    // The bottom dock's panels lie side by side: its splitter moves along x and keeps each panel at its least width (req-744).
    const row = this.sideOf(aId) === 'bottom';
    const aH = row ? a.offsetWidth : a.offsetHeight;
    const total = aH + (row ? b.offsetWidth : b.offsetHeight);
    const start = row ? event.clientX : event.clientY;
    const min = row ? BOTTOM_PANEL_MIN_PX : DockService.MIN_PANEL_PX;

    this.beginPointerGesture(event, row ? 'col-resize' : 'row-resize', (ev) => {
      const na = Math.max(min, Math.min(total - min, aH + ((row ? ev.clientX : ev.clientY) - start)));
      this.patch((s) => ({ ...s, flexes: { ...s.flexes, [aId]: na, [bId]: total - na } }));
    });
  }

  // ---- dock outer-edge resize ----

  startDockResize(side: DockSide, event: PointerEvent): void {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    if (side === 'bottom') {
      // The band grows as the pointer moves up: measure from its own
      // bottom edge so a status bar / other chrome below it doesn't skew
      // the value.
      const anchor =
        this.dockEls.get('bottom')?.getBoundingClientRect().bottom ?? window.innerHeight;
      this.beginPointerGesture(event, 'row-resize', (ev) => {
        this.setBottomHeight(anchor - ev.clientY);
      });
      return;
    }
    // From the dock's own outer edge: the workspace rail stands left of the left dock.
    const rect = this.dockEls.get(side)?.getBoundingClientRect();
    const edge = side === 'left' ? (rect?.left ?? 0) : (rect?.right ?? window.innerWidth);
    this.beginPointerGesture(event, 'col-resize', (ev) => {
      this.setDockWidth(side, Math.abs(ev.clientX - edge));
    });
  }

  /**
   * The editor band's splitter: grows the band as the pointer
   * moves up -- the widget list below just flexes. Delta-based (like
   * `startSplit`): the band's top edge is fixed, so only the pointer's
   * travel matters. Height state lives in `PaneService`.
   */
  startEditorBandResize(side: DockSide, event: PointerEvent): void {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const band = (event.target as HTMLElement).previousElementSibling as HTMLElement | null;
    if (!band) {
      return;
    }
    const startY = event.clientY;
    const startHeight = band.getBoundingClientRect().height;
    this.beginPointerGesture(event, 'row-resize', (ev) => {
      this.panes.setBandHeight(side, startHeight + (startY - ev.clientY));
    });
  }

  private beginPointerGesture(
    event: PointerEvent,
    cursor: string,
    onMove: (ev: PointerEvent) => void,
  ): void {
    const el = event.target as HTMLElement;
    el.setPointerCapture?.(event.pointerId);
    this.resizing.set(true);
    this.setGlobalGesture(cursor);
    const move = (ev: PointerEvent): void => onMove(ev);
    const up = (): void => {
      el.releasePointerCapture?.(event.pointerId);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      this.resizing.set(false);
      this.setGlobalGesture(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  private setGlobalGesture(cursor: string | null): void {
    if (typeof document === 'undefined') {
      return;
    }
    document.body.style.cursor = cursor ?? '';
    document.body.style.userSelect = cursor ? 'none' : '';
  }

  private patch(fn: (s: DockState) => DockState): void {
    this.state.update(fn);
    this.settle(false);
    this.persist();
  }

  private persist(): void {
    try {
      const views: Record<string, DockState> = {};
      for (const [id, v] of Object.entries(this.slots)) {
        views[id] = layoutOf(v);
      }
      views[this._activeView()] = this.layout();
      localStorage.setItem(
        this.key(),
        JSON.stringify({ active: this._activeView(), views, frame: FRAME_REVISION }),
      );
    } catch {
      // Private-mode / storage-disabled: a non-persisted session is fine.
    }
  }

  private read(): DockState {
    // The frame's views, stored before the frame, go onto it once -- before anything is drawn (req-740).
    reframeWorkingLayouts(localStorage, this.key());
    const base = this.defaultState();
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(this.key());
    } catch {
      return base;
    }
    if (!raw) {
      return base;
    }
    try {
      const saved = JSON.parse(raw) as Partial<DockState> & {
        active?: unknown;
        views?: Record<string, Partial<DockState>>;
      };
      if (saved.views !== undefined && saved.views !== null && typeof saved.views === 'object') {
        // The per-view blob (ADR-0089). A parked view stays as stored -- with
        // its plugin panels -- until `switchView` merges it; only the active
        // one is read now.
        const active = typeof saved.active === 'string' ? saved.active : DockService.DEFAULT_VIEW;
        const { [active]: current, ...parked } = saved.views;
        this.slots = parked as Record<string, DockState>;
        this._activeView.set(active);
        if (current === undefined) {
          return base;
        }
        this.storedActive = current;
        this.unloaded.take(current, this.registry.allWidgetIds());
        return this.merge(base, current, this.frameOf(active));
      }
      // A layout stored before views: it is the Notes view.
      this.storedActive = saved;
      this.unloaded.take(saved, this.registry.allWidgetIds());
      return this.merge(base, saved, this.frameOf(DockService.DEFAULT_VIEW));
    } catch {
      return base;
    }
  }

  /**
   * Fold a stored blob onto the defaults, dropping anything unrecognised. A panel missing from the blob goes
   * to its descriptor's default dock: by the registry's order, or -- with `frame`, the frame's lists for a
   * layout declared on the frame (a preset's of one of the frame's views, or a description's) -- by the
   * frame (D-171). In a layout of the frame a panel that arrives in a bottom dock the blob held nothing in
   * folds it (`withArrival`, D-185).
   */
  private merge(base: DockState, stored: Partial<DockState>, frame?: RegionLists): DockState {
    // A panel that replaced others (SDK 1.54 `aliases`) takes their stored place.
    const saved = migrateWidgetAliases(stored, this.registry.aliasTable());
    const known = new Set<WidgetId>(this.registry.allWidgetIds());
    const clean = (list: unknown): WidgetId[] =>
      Array.isArray(list) ? list.filter((x): x is WidgetId => known.has(x as WidgetId)) : [];

    const left = clean(saved.dock?.left);
    const right = clean(saved.dock?.right);
    const bottom = clean(saved.dock?.bottom);
    // Read before the missing widgets join the lists below, which are these arrays.
    const noBand = bottom.length === 0;
    // A layout stored before the icon strip kept the widgets deselected in
    // the View menu in a list of their own, outside every dock: they come
    // back to their default dock, closed.
    const legacyOff = new Set(clean((saved as { hidden?: unknown }).hidden));
    const lists: Record<DockSide, WidgetId[]> = { left, right, bottom };
    const placed = new Set<WidgetId>([...left, ...right, ...bottom]);
    // Any widget missing from the stored blob (e.g. one added by an app
    // update) goes back to its descriptor's default dock, in order.
    for (const w of this.registry.widgets()) {
      if (!placed.has(w.id)) {
        // A panel the frame names goes to the dock the frame names it in (D-171).
        const dock = dockOnFrame(w.id, frame) ?? w.defaultDock;
        lists[dock].splice(this.orderedInsertIndex(dock, w.id, lists[dock], frame === undefined ? undefined : (frame[dock] ?? [])), 0, w.id);
      }
    }

    const num = (v: unknown, fallback: number): number =>
      typeof v === 'number' && Number.isFinite(v) ? v : fallback;
    const foldedSides = DOCK_SIDES.filter(
      (side) => Array.isArray(saved.foldedSides) && saved.foldedSides.includes(side),
    );

    // A panel younger than the stored layout arrives as its descriptor says, as in `absorbRegistry`: a view he arranged
    // does not open one more panel by itself.
    const unheard = (id: WidgetId): boolean => saved.open !== undefined && !placed.has(id);

    return {
      dock: lists,
      flexes: Object.fromEntries(
        this.registry.allWidgetIds().map((id) => [id, num(saved.flexes?.[id], base.flexes[id])]),
      ) as Record<WidgetId, number>,
      open: Object.fromEntries(
        this.registry.allWidgetIds().map((id) => [
          id,
          !legacyOff.has(id) &&
            (typeof saved.open?.[id] === 'boolean' ? saved.open[id] : unheard(id) ? this.registry.descriptor(id)?.defaultOpen === true : base.open[id]),
        ]),
      ) as Record<WidgetId, boolean>,
      collapsed: Object.fromEntries(
        this.registry
          .allWidgetIds()
          .filter((id) => saved.collapsed?.[id] === true)
          .map((id) => [id, true]),
      ) as Record<WidgetId, boolean>,
      leftW: Math.max(SIDE_MIN_PX, num(saved.leftW, base.leftW)),
      rightW: Math.max(SIDE_MIN_PX, num(saved.rightW, base.rightW)),
      bottomH: Math.max(BOTTOM_MIN_PX, num(saved.bottomH, base.bottomH)),
      foldedSides: this.withArrival(foldedSides, frame, noBand, lists.bottom),
    };
  }

  /**
   * `folded` with the bottom dock folded when a panel took its place in a bottom dock the layout held nothing
   * in (`noBand`), in a layout of the frame (`frame`, its lists): a view of the frame has no bottom band (D-185),
   * so a panel of a plugin switched on later, or one a stored layout never had, waits there until the owner opens
   * the dock. In a view of the owner's own -- no `frame` -- it arrives as it always did.
   */
  private withArrival(folded: DockSide[], frame: RegionLists | undefined, noBand: boolean, bottom: readonly WidgetId[]): DockSide[] {
    return frame !== undefined && noBand && bottom.length > 0 && !folded.includes('bottom') ? [...folded, 'bottom'] : folded;
  }
}
