import { Injectable, computed, signal } from '@angular/core';
import { withSizes, type AreaSizes } from './drawn-areas';
import type { PaneArea } from './pane-areas';
import { BAND_HEIGHT, slotOfSnapshot, snapshotOfSlot, snapshotPaneNums, type PaneDockSide, type PaneLayoutSnapshot, type PaneRecord } from './pane-snapshot';
import { detachPane, reattachPane, resetSlot } from './slot-docks';
import { activateTab, closeTabIn, divideAt, divideDownAt, focusPane, leadWith, moveTab, moveTabTo, openTab, openTabAfter, paneHolding, pullTo, reorderTab, showTab, slotAddTab, slotRemoveTab, withArea, withoutEmpty, type TabPlace } from './slot-edits';
import { type ViewSlot, currentArea, dockSideOf, emptySlot, isEmptyArea, slotHolds, slotPaneIds, slotRemapIds, slotRenameTab, slotTabs } from './view-slot';

export type { DockedPaneSnapshot, PaneDockSide, PaneLayoutSnapshot, PaneRecord } from './pane-snapshot';

/** The view every layout belongs to until the user makes another one (ADR-0089). */
export const DEFAULT_VIEW_ID = 'notes';

/** Where a pane lives: the document area's band, or one dock's editor. */
export type PaneRegion = 'center' | `dock-${PaneDockSide}`;

const FIRST_PANE_ID = 'p1';

/**
 * Owns the editor layout (ADR-0156): the document area is one **area** or several beside and above each other, each with a
 * **band** -- its open documents in one order, one pane and one document to each entry -- seen through an aperture whose
 * slots `PagerService` lays around the **active** entry (the middle one). Beside them each dock can host one editor pane
 * with its own tab strip.
 *
 * The **caret's** pane is where he writes (`focusedId`); its area is the **current** one, and while the caret is in a
 * docked editor the area he used last is. `band`, `activeId`, `middlePath`, `beside` speak of the current area. A focus
 * that lands in a column in view moves the caret only; a band is pulled only by an explicit call -- `activate`,
 * `setActive` and the pagers' pulls. A new document enters right after the caret's entry and becomes the active one,
 * with the caret.
 *
 * `EditorService` stays the single registry of open documents; its "active document" is the caret's pane's
 * document, so every command that edits acts on the caret's document. One pane per path in a view, whatever the area.
 *
 * The layout is one value, a `ViewSlot`; what a click or a key does to it are the pure functions of `slot-edits.ts` and
 * `slot-docks.ts`. This service holds the slots of all views, mints the pane ids and answers questions.
 */
@Injectable({ providedIn: 'root' })
export class PaneService {
  // Restored across a restart by `SessionService` (ADR-0043), which calls `restore()` once at startup.
  private readonly slot = signal<ViewSlot>(emptySlot(FIRST_PANE_ID, BAND_HEIGHT.default));
  private nextPaneNum = 2;
  /** Whether an entry is on the screen; `PagerService` hands the answer in. Until then every entry is. */
  private onScreen: (paneId: string) => boolean = () => true;
  /** The area that stays while the document that is its last one is swapped for another. */
  private keptArea: string | null = null;

  /** Views (ADR-0089): `slot` is the ACTIVE view's layout; every other view's waits here. */
  private readonly _activeView = signal<string>(DEFAULT_VIEW_ID);
  private readonly _otherViews = signal<Record<string, ViewSlot>>({});
  readonly activeViewId = this._activeView.asReadonly();

  private readonly panes = computed(() => this.slot().panes);
  private readonly dockPanes = computed(() => this.slot().dockPanes);
  private readonly bandHeights = computed(() => this.slot().bandHeights);
  /** The areas: column by column from the left, each from the top. */
  readonly areas = computed(() => this.slot().areas);
  /** The ids of the areas from the last used on. */
  readonly usedAreas = computed(() => this.slot().used);
  /** The area with the caret, else the one used last. */
  readonly currentArea = computed(() => currentArea(this.slot()));
  /** The current area's pane ids, in order. */
  readonly band = computed(() => this.currentArea().band);
  /** The current area's active entry: the middle of its aperture. */
  readonly activeId = computed(() => this.currentArea().active);
  /** The active entry's index on its band. */
  readonly activeIndex = computed(() => this.band().indexOf(this.activeId()));
  /** The active entry's document -- Pia's focus document (§ 10.3); `null` while the area holds nothing. */
  readonly middlePath = computed(() => this.pane(this.activeId())?.active ?? null);
  /** The current area's wish of the slider; `null` -- as many as fit. */
  readonly wanted = computed(() => this.currentArea().wanted);
  /** The columns he asked for with "open beside" in the current area; `null` -- none. */
  readonly beside = computed(() => this.currentArea().beside);
  /** The widths he gave the columns of the current area, for each number of columns. */
  readonly shares = computed(() => this.currentArea().shares);
  /** The band index of the caret's pane; -1 when the caret is in a docked editor. */
  readonly ringFocus = computed(() => this.band().indexOf(this.focusedId()));

  /** Every pane: the areas' bands left to right first, then the dock editors left -> right -> bottom. */
  readonly paneIds = computed<readonly string[]>(() => slotPaneIds(this.slot()), { equal: sameIds });
  /** The caret's pane. */
  readonly focusedId = computed(() => this.slot().focusedId);
  readonly focusedPane = computed<PaneRecord | null>(() => this.pane(this.focusedId()));

  pane(id: string): PaneRecord | null {
    return this.panes()[id] ?? null;
  }

  /** The pane (if any) already showing `path` as a tab -- the caret's pane wins if it qualifies. */
  paneIdFor(path: string): string | null {
    return paneHolding(this.slot(), path);
  }

  /** The area `paneId` stands in; `null` for a docked editor. */
  areaOf(paneId: string): PaneArea | null {
    return this.areas().find(({ band }) => band.includes(paneId)) ?? null;
  }

  /** `PagerService` hands in which entries are on the screen, so a focus knows whether to pull. */
  useAperture(inView: (paneId: string) => boolean): void {
    this.onScreen = inView;
  }

  /** Whether `paneId` is a band entry on the screen just now. */
  inView(paneId: string): boolean {
    return this.areaOf(paneId) !== null && this.onScreen(paneId);
  }

  /**
   * The caret goes to `paneId` (a click or keystroke landing in its editor); the band does not move. A band
   * entry out of view cannot be clicked: a focus sent there (F6, a command) pulls it to the middle first.
   */
  focus(paneId: string): void {
    this.slot.update((slot) => focusPane(slot, paneId, this.onScreen));
  }

  /** Pulls the band until `paneId` stands in the middle; the caret stays where it is. No-op off the band. */
  setActive(paneId: string): void {
    this.slot.update((slot) => pullTo(slot, paneId));
  }

  /**
   * Opens `path`: a document open already takes the caret, pulled to the middle only when it is out of view --
   * one in view stands where it is (`show`, D-217); a new
   * one enters right after the document he came from -- the caret's entry, which is the active one unless he
   * writes in a side column -- becomes active and takes the caret. The empty pane of an empty
   * band, or an empty entry with the caret, takes it in place. With the caret in a docked editor the
   * document opens there as a tab, as a dock always did.
   */
  open(path: string): void {
    this.slot.update((slot) => openTab(slot, path, this.onScreen, this.mint));
  }

  /**
   * req-890: the open document `path` moves on the band to stand right after `anchorId`'s entry, which stays the
   * active one; the caret goes to `path`. Falls back to {@link open} when the two do not share an area.
   */
  openAfter(anchorId: string, path: string): void {
    const placed = openTabAfter(this.slot(), anchorId, path);
    if (placed === null) {
      this.open(path);
    } else {
      this.slot.set(placed);
    }
  }

  /** Activates `path` in `paneId` and gives that pane the caret; a band entry is pulled to the middle. */
  activate(paneId: string, path: string): void {
    this.slot.update((slot) => activateTab(slot, paneId, path));
  }

  /**
   * A click on a tab (D-216): activates `path` in `paneId` and gives that pane the caret. A band entry in view
   * stays where it stands -- nothing on the band moves; only one out of view is pulled to the middle.
   */
  show(paneId: string, path: string): void {
    this.slot.update((slot) => showTab(slot, paneId, path, this.onScreen));
  }

  /** Reorders `path` within its own pane's tab strip (a docked editor's strip). */
  reorder(paneId: string, path: string, toIndex: number): void {
    this.slot.update((slot) => reorderTab(slot, paneId, path, toIndex));
  }

  /**
   * The tab `path` goes to a place in the row of an area, or to a new area at a side of one, with the caret; its area goes
   * with its last document. Within its own row the active entry stays active, so its neighbours change.
   */
  moveTabTo(path: string, place: TabPlace): void {
    this.slot.update((slot) => moveTabTo(slot, path, place, this.mint));
  }

  /** *Divide right*: the document of `paneId` goes to a new area right of its own, which takes `part` of its width. */
  divideRight(paneId: string, part: number): void {
    this.slot.update((slot) => divideAt(slot, paneId, part));
  }

  /** Divides the area of `paneId`: its document goes to a new area below, which takes half of the height. */
  divideDown(paneId: string): void {
    this.slot.update((slot) => divideDownAt(slot, paneId));
  }

  /** The parts of the document area the areas have from now on. */
  setAreaSizes(sizes: AreaSizes): void {
    this.slot.update((slot) => ({ ...slot, areas: withSizes(slot.areas, sizes) }));
  }

  /**
   * The area of the document `path` stays, also without a document, until the function handed back is called: its tab is
   * swapped. An "open beside" of that area is then what it was.
   */
  keepAreaOf(path: string): () => void {
    const kept = this.areaOf(this.paneIdFor(path) ?? '');
    this.keptArea = kept?.id ?? null;
    return () => {
      this.keptArea = null;
      if (kept !== null) {
        this.editArea(kept.id, (area) => ({ ...area, beside: kept.beside }));
        this.slot.update((slot) => dropEmptyArea(slot, kept.id));
      }
    };
  }

  /** A view's declared documents (req-743) lead the current band in their order; the middle of them -- the left of two -- is active, with the caret. */
  leadBand(keys: readonly string[]): void {
    this.slot.update((slot) => leadWith(slot, keys));
  }

  /** The slider's wish of an area; `null` -- as many as fit. */
  setWanted(count: number | null, areaId = this.currentArea().id): void {
    this.editArea(areaId, (area) => ({ ...area, wanted: count === null ? null : Math.max(1, Math.round(count)) }));
  }

  /** The columns asked for with "open beside" in an area; under two there is nothing to keep. */
  setBeside(count: number | null, areaId = this.currentArea().id): void {
    this.editArea(areaId, (area) => ({ ...area, beside: count === null || count < 2 ? null : Math.round(count) }));
  }

  /** The slider's wish for more columns than the readable width fits; it stays when a document is closed. */
  setNarrow(count: number | null, areaId = this.currentArea().id): void {
    this.editArea(areaId, (area) => ({ ...area, narrow: count === null || count < 2 ? null : Math.round(count) }));
  }

  /** The widths `count` columns have from now on in an area; `null` -- equal. */
  setShares(count: number, shares: readonly number[] | null, areaId = this.currentArea().id): void {
    this.editArea(areaId, (area) => {
      const { [count]: _before, ...rest } = area.shares;
      return { ...area, shares: shares === null ? rest : { ...rest, [count]: shares } };
    });
  }

  /** Closes `path` in `paneId` only; an area goes with its last document, the last area stays, empty. */
  closeInPane(paneId: string, path: string): void {
    this.slot.update((slot) => closeTabIn(slot, paneId, path, this.keptArea));
  }

  /** Closes `path` in the active view only (the tab's X while another view still shows it). */
  closeInActiveView(path: string): void {
    for (const id of this.paneIds()) {
      this.closeInPane(id, path);
    }
  }

  /** Closes `path` wherever it is open, in every view (the document itself is going away). */
  closeEverywhere(path: string): void {
    this.closeInActiveView(path);
    this.mapOtherViews((slot) => slotRemoveTab(slot, path));
  }

  /**
   * Moves `path` to `toPaneId` (the tab drag across strips). Into a docked editor it lands at `toIndex` in its
   * strip; onto a band entry it enters the band as its own entry right after that one (an empty entry takes
   * it in place), active with the caret.
   * A pane the move empties leaves the layout.
   */
  moveToPane(path: string, toPaneId: string, toIndex: number): void {
    this.slot.update((slot) => moveTab(slot, path, toPaneId, toIndex, this.mint));
  }

  // --- views (ADR-0089) ---------------------------------------------------

  /** Startup only: names the view the restored layout belongs to, without swapping anything. */
  setActiveViewId(id: string): void {
    this._activeView.set(id);
  }

  /** The ids of the views that hold a tab for `key` (the active one included). */
  viewsHolding(key: string): string[] {
    const others = Object.entries(this._otherViews()).filter(([, slot]) => slotHolds(slot, key));
    return [...(slotHolds(this.slot(), key) ? [this._activeView()] : []), ...others.map(([id]) => id)];
  }

  /** Every tab key `viewId` holds, in pane order. */
  tabsOfView(viewId: string): string[] {
    const slot = viewId === this._activeView() ? this.slot() : this._otherViews()[viewId];
    return slot === undefined ? [] : slotTabs(slot);
  }

  /** Every tab key any view holds. */
  allTabKeys(): Set<string> {
    return new Set([this.slot(), ...Object.values(this._otherViews())].flatMap(slotTabs));
  }

  /** Brings `key` into `viewId` as a tab (one document, several views); no-op where it already is. */
  showInView(viewId: string, key: string): void {
    if (viewId === this._activeView()) {
      if (!this.tabsOfView(viewId).includes(key)) {
        this.open(key);
      }
      return;
    }
    const slot = this._otherViews()[viewId] ?? this.freshSlot();
    this._otherViews.update((views) => ({ ...views, [viewId]: slotAddTab(slot, key, this.mint) }));
  }

  /** Takes `key` out of `viewId` only; the other views keep it. */
  hideInView(viewId: string, key: string): void {
    if (viewId === this._activeView()) {
      this.closeInActiveView(key);
      return;
    }
    const slot = this._otherViews()[viewId];
    if (slot !== undefined) {
      this._otherViews.update((views) => ({ ...views, [viewId]: slotRemoveTab(slot, key) }));
    }
  }

  /** Makes `to` the active view: the current layout is parked, `to`'s layout (or an empty one) loaded. */
  switchView(to: string): void {
    const from = this._activeView();
    if (to === from) {
      return;
    }
    const { [to]: next = this.freshSlot(), ...rest } = this._otherViews();
    this._otherViews.set({ ...rest, [from]: this.slot() });
    this.slot.set(next);
    this._activeView.set(to);
  }

  /** "Save current layout as a view": `newId` starts as a copy of the active layout (same documents, fresh pane ids). */
  cloneActiveViewTo(newId: string): void {
    const copy = slotRemapIds(this.slot(), this.mint);
    this._otherViews.update((views) => ({ ...views, [newId]: copy }));
  }

  /** Forgets a view's layout (the view was deleted; it is not the active one). */
  dropView(id: string): void {
    this._otherViews.update((views) => {
      const { [id]: _gone, ...rest } = views;
      return rest;
    });
  }

  // --- dock regions ------------------------------------------

  /** The pane living in `side`'s editor band, or `null`. */
  dockPane(side: PaneDockSide): string | null {
    return this.dockPanes()[side];
  }

  /** Which region hosts `paneId`; `null` for an unknown id. */
  regionOf(paneId: string): PaneRegion | null {
    const side = dockSideOf(this.dockPanes(), paneId);
    return side !== null ? `dock-${side}` : this.areaOf(paneId) !== null ? 'center' : null;
  }

  /** The editor band's height for `side`, in px. */
  bandHeight(side: PaneDockSide): number {
    return this.bandHeights()[side];
  }

  /** Band-height splitter drag; clamped to the same bounds as a dock band. */
  setBandHeight(side: PaneDockSide, px: number): void {
    const clamped = Math.max(BAND_HEIGHT.min, Math.min(BAND_HEIGHT.max, px));
    this.slot.update((slot) => ({ ...slot, bandHeights: { ...slot.bandHeights, [side]: clamped } }));
  }

  /**
   * Moves `paneId` into `side`'s editor band. An occupant of that dock comes back to the band first -- a dock
   * hosts one editor, and no drag ever loses a pane. The moved pane ends with the caret.
   */
  detachToDock(paneId: string, side: PaneDockSide): void {
    this.slot.update((slot) => detachPane(slot, paneId, side, this.mint));
  }

  /**
   * Moves a docked pane back to the band: it enters as a new document does -- right after the active entry,
   * active, with the caret -- or takes the place of the band's lone empty pane. Each of its tabs becomes an
   * entry of its own, the pane's active one first.
   */
  reattachToCenter(paneId: string): void {
    this.slot.update((slot) => reattachPane(slot, paneId, this.mint));
  }

  /** View → Reset layout's editor half: every docked pane back, the areas joined into one, band heights and column widths reset, the caret on the active entry. */
  resetRegions(): void {
    this.slot.update((slot) => resetSlot(slot, this.mint));
  }

  /** A file/folder rename or a *Save as* fork: re-points every pane's reference to `oldPath` at `newPath`. */
  renamePath(oldPath: string, newPath: string): void {
    this.slot.update((slot) => slotRenameTab(slot, oldPath, newPath));
    this.mapOtherViews((slot) => slotRenameTab(slot, oldPath, newPath));
  }

  // --- session restore (ADR-0043) -------------------------------------

  /** The active view's layout, for `SessionService` to persist: the band, its active entry, the wish. */
  snapshot(): PaneLayoutSnapshot {
    return snapshotOfSlot(this.slot());
  }

  /** The layout of every view that is not the active one, by view id. */
  snapshotOtherViews(): Record<string, PaneLayoutSnapshot> {
    return Object.fromEntries(Object.entries(this._otherViews()).map(([id, slot]) => [id, snapshotOfSlot(slot)]));
  }

  /**
   * Rebuilds the active view's layout from a persisted snapshot -- a band, or a split tree written before
   * req-763, read as the band (`pane-snapshot.ts`). `keepPath` is asked for every tab; one that no longer
   * resolves is dropped. Returns `true` when a non-empty layout was restored, so the caller can skip its
   * default "open today's note".
   */
  restore(snap: PaneLayoutSnapshot, keepPath: (path: string) => boolean): boolean {
    this.clearCounterPast(snap);
    const slot = slotOfSnapshot(snap, keepPath, this.mint);
    if (slot === null) {
      const taken = Object.values(this._otherViews()).flatMap((s) => slotPaneIds(s));
      this.slot.set(emptySlot(taken.includes(FIRST_PANE_ID) ? this.mint() : FIRST_PANE_ID, BAND_HEIGHT.default));
      if (taken.length === 0) {
        this.nextPaneNum = 2;
      }
      this.recomputeCounter();
      return false;
    }
    this.slot.set(slot);
    this.recomputeCounter();
    return true;
  }

  /** Rebuilds the layouts of the views that are not active (ADR-0089), each read like {@link restore}. */
  restoreOtherViews(layouts: Record<string, PaneLayoutSnapshot>, keepPath: (path: string) => boolean): void {
    const others: Record<string, ViewSlot> = {};
    for (const [id, snap] of Object.entries(layouts)) {
      if (id === this._activeView()) {
        continue;
      }
      this.clearCounterPast(snap);
      const slot = slotOfSnapshot(snap, keepPath, this.mint);
      if (slot !== null) {
        others[id] = slot;
      }
    }
    this._otherViews.set(others);
    this.recomputeCounter();
  }

  // --- internals ------------------------------------------------------

  private readonly mint = (): string => `p${this.nextPaneNum++}`;

  private editArea(areaId: string, edit: (area: PaneArea) => PaneArea): void {
    this.slot.update((slot) => {
      const area = slot.areas.find(({ id }) => id === areaId);
      return area === undefined ? slot : withArea(slot, edit(area));
    });
  }

  private mapOtherViews(fn: (slot: ViewSlot) => ViewSlot): void {
    this._otherViews.update((views) => Object.fromEntries(Object.entries(views).map(([id, slot]) => [id, fn(slot)])));
  }

  private freshSlot(): ViewSlot {
    return emptySlot(this.mint(), BAND_HEIGHT.default);
  }

  /** Lifts the id counter past every pane id `snap` uses, before panes are minted for it. */
  private clearCounterPast(snap: PaneLayoutSnapshot): void {
    this.nextPaneNum = Math.max(this.nextPaneNum, ...snapshotPaneNums(snap).map((n) => n + 1));
  }

  /** The id counter must clear every pane of every view. */
  private recomputeCounter(): void {
    const slots = [this.slot(), ...Object.values(this._otherViews())];
    const nums = slots.flatMap((s) => slotPaneIds(s)).map((id) => Number(id.replace(/^p/, '')) || 0);
    this.nextPaneNum = Math.max(1, ...nums, this.nextPaneNum - 1) + 1;
  }
}

/** An area that lost its last document while it was kept, and got no other. */
function dropEmptyArea(slot: ViewSlot, id: string): ViewSlot {
  const area = slot.areas.find((other) => other.id === id);
  return area !== undefined && isEmptyArea(slot, area) ? withoutEmpty(slot, area.band[0], null) : slot;
}

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, at) => id === b[at]);
}
