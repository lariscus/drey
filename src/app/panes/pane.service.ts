import { Injectable, computed, signal } from '@angular/core';
import { bandRoot } from './pane-ring';
import { BAND_HEIGHT, slotOfSnapshot, snapshotOfSlot, snapshotPaneNums, type PaneDockSide, type PaneLayoutSnapshot, type PaneRecord } from './pane-snapshot';
import type { PaneNode } from './pane-tree';
import { inAperture } from './pager/pager-window';
import { detachPane, reattachPane, resetSlot } from './slot-docks';
import { activateTab, closeTabIn, focusPane, leadWith, moveEntry, moveTab, openTab, openTabAfter, paneHolding, pullTo, reorderTab, showTab } from './slot-edits';
import { type ViewSlot, dockSideOf, emptySlot, slotAddTab, slotHolds, slotPaneIds, slotRemapIds, slotRemoveTab, slotRenameTab, slotTabs } from './view-slot';

export type { DockedPaneSnapshot, PaneDockSide, PaneLayoutSnapshot, PaneRecord } from './pane-snapshot';

/** The view every layout belongs to until the user makes another one (ADR-0089). */
export const DEFAULT_VIEW_ID = 'notes';

/** Where a pane lives: the document area's band, or one dock's editor. */
export type PaneRegion = 'center' | `dock-${PaneDockSide}`;

const FIRST_PANE_ID = 'p1';

/**
 * Owns the editor layout (ADR-0037, req-763): the document area is a **band** -- the
 * active view's open documents in one order, one pane and one document to each entry -- seen through a fixed
 * aperture whose slots `PagerService` lays around the **active** entry (the middle one). Beside the band each
 * dock can host one editor pane with its own tab strip.
 *
 * Two things that were one: the **active** entry is what the aperture centres on and what Pia's focus
 * document is (`activeId`, `middlePath`); the **caret's** pane is where he writes (`focusedId`). A focus
 * that lands in a column in view (a click into its editor) moves the caret only; the band is pulled only by
 * an explicit call -- `activate` (a tab click, a document opened again), `setActive` and `PagerService`'s
 * pulls. A new document enters right after the caret's entry (the active one unless he writes beside it)
 * and becomes the active one, with the caret.
 *
 * `EditorService` stays the single registry of open documents; its "active document" is the caret's pane's
 * document, so every command that edits acts on the caret's document (ADR-0037's facade, unchanged).
 * One pane per path: a document open in one pane is not open in another.
 *
 * The layout is one value, a `ViewSlot`; what a click or a key does to it are the pure functions of `slot-edits.ts` and
 * `slot-docks.ts`. This service holds the slots of all views, mints the pane ids and answers questions.
 */
@Injectable({ providedIn: 'root' })
export class PaneService {
  // Restored across a restart by `SessionService` (ADR-0043), which calls `restore()` once at startup.
  private readonly slot = signal<ViewSlot>(emptySlot(FIRST_PANE_ID, BAND_HEIGHT.default));
  private nextPaneNum = 2;
  /** How many slots the aperture has; `PagerService` hands its count in. Until then every entry is in view. */
  private apertureCount: () => number = () => Number.MAX_SAFE_INTEGER;

  /** Views (ADR-0089): `slot` is the ACTIVE view's layout; every other view's waits here. */
  private readonly _activeView = signal<string>(DEFAULT_VIEW_ID);
  private readonly _otherViews = signal<Record<string, ViewSlot>>({});
  readonly activeViewId = this._activeView.asReadonly();

  private readonly panes = computed(() => this.slot().panes);
  private readonly dockPanes = computed(() => this.slot().dockPanes);
  private readonly bandHeights = computed(() => this.slot().bandHeights);
  /** The band's pane ids, in order. */
  readonly band = computed(() => this.slot().band);
  /** The active entry's pane: the middle of the aperture. */
  readonly activeId = computed(() => this.slot().active);
  /** The active entry's index on the band. */
  readonly activeIndex = computed(() => this.band().indexOf(this.activeId()));
  /** The active entry's document -- Pia's focus document (§ 10.3); `null` while the band holds nothing. */
  readonly middlePath = computed(() => this.pane(this.activeId())?.active ?? null);
  /** The slider's wish for this view; `null` -- as many as fit. */
  readonly wanted = computed(() => this.slot().wanted);
  /** The columns he asked for with "open beside" in this view; `null` -- none. */
  readonly beside = computed(() => this.slot().beside);
  /** The widths he gave the columns of this view, for each number of columns. */
  readonly shares = computed(() => this.slot().shares);
  /** The band drawn as a node: one leaf, or a row of leaves. */
  readonly root = computed<PaneNode>(() => bandRoot(this.band()));
  /** The band's entries as leaves, in order. */
  readonly ring = computed<readonly PaneNode[]>(() => this.band().map((paneId): PaneNode => ({ kind: 'leaf', paneId })));
  /** The band index of the caret's pane; -1 when the caret is in a docked editor. */
  readonly ringFocus = computed(() => this.band().indexOf(this.focusedId()));

  /** Every pane: the band in order first, then the dock editors left -> right -> bottom. */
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

  /** `PagerService` hands in how many slots the aperture has, so a focus knows what is in view. */
  useApertureCount(count: () => number): void {
    this.apertureCount = count;
  }

  /** Whether `paneId` is a band entry the aperture shows just now. */
  inView(paneId: string): boolean {
    const band = this.band();
    return inAperture(band.indexOf(paneId), band.length, this.activeIndex(), this.apertureCount());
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
   * active one; the caret goes to `path`. Falls back to {@link open} when either is not on the band.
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

  /** The band's entry at `from` goes to `to` (the drag); the active entry stays active, so its neighbours change. */
  moveInBand(from: number, to: number): void {
    this.slot.update((slot) => moveEntry(slot, from, to));
  }

  /** A view's declared documents (req-743) lead the band in their order; the middle of them -- the left of two -- is active, with the caret. */
  leadBand(keys: readonly string[]): void {
    this.slot.update((slot) => leadWith(slot, keys));
  }

  /** The slider's wish for this view; `null` -- as many as fit. */
  setWanted(count: number | null): void {
    this.slot.update((slot) => ({ ...slot, wanted: count === null ? null : Math.max(1, Math.round(count)) }));
  }

  /** The columns asked for with "open beside"; under two there is nothing to keep. */
  setBeside(count: number | null): void {
    this.slot.update((slot) => ({ ...slot, beside: count === null || count < 2 ? null : Math.round(count) }));
  }

  /** The widths `count` columns have from now on in this view; `null` -- equal. */
  setShares(count: number, shares: readonly number[] | null): void {
    this.slot.update((slot) => {
      const { [count]: _before, ...rest } = slot.shares;
      return { ...slot, shares: shares === null ? rest : { ...rest, [count]: shares } };
    });
  }

  /** Closes `path` in `paneId` only; an entry left empty leaves the band (the band's last one stays, empty). */
  closeInPane(paneId: string, path: string): void {
    this.slot.update((slot) => closeTabIn(slot, paneId, path));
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
    return side !== null ? `dock-${side}` : this.band().includes(paneId) ? 'center' : null;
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

  /** View → Reset layout's editor half: every docked pane back to the band, band heights and column widths reset, the caret on the active entry. */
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
  private readonly onScreen = (paneId: string): boolean => this.inView(paneId);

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

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, at) => id === b[at]);
}
