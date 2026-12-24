import { Injectable, computed, signal } from '@angular/core';
import { enterAfter, enterAfterActive, leaveBand, ledBand, moveInBand, placedAfter, type BandState } from './pane-band';
import { bandRoot } from './pane-ring';
import {
  BAND_HEIGHT,
  DOCK_SIDES,
  slotOfSnapshot,
  snapshotOfSlot,
  snapshotPaneNums,
  type PaneDockSide,
  type PaneLayoutSnapshot,
  type PaneRecord,
} from './pane-snapshot';
import { moveWithinArray, type PaneNode } from './pane-tree';
import type { ColumnShares } from './pager/column-shares';
import { inAperture } from './pager/pager-window';
import {
  ViewSlot,
  emptySlot,
  slotAddTab,
  slotHolds,
  slotPaneIds,
  slotRemapIds,
  slotRemoveTab,
  slotRenameTab,
  slotTabs,
} from './view-slot';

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
 */
@Injectable({ providedIn: 'root' })
export class PaneService {
  // Restored across a restart by `SessionService` (ADR-0043), which calls `restore()` once at startup.
  private readonly _band = signal<readonly string[]>([FIRST_PANE_ID]);
  private readonly _activeId = signal<string>(FIRST_PANE_ID);
  private readonly _panes = signal<Record<string, PaneRecord>>({
    [FIRST_PANE_ID]: { id: FIRST_PANE_ID, tabs: [], active: null },
  });
  private readonly _focusedId = signal<string>(FIRST_PANE_ID);
  private readonly _dockPanes = signal<Record<PaneDockSide, string | null>>({ left: null, right: null, bottom: null });
  private readonly _bandHeights = signal<Record<PaneDockSide, number>>({
    left: BAND_HEIGHT.default,
    right: BAND_HEIGHT.default,
    bottom: BAND_HEIGHT.default,
  });
  private readonly _wanted = signal<number | null>(null);
  private readonly _beside = signal<number | null>(null);
  private readonly _shares = signal<ColumnShares>({});
  private nextPaneNum = 2;
  /** How many slots the aperture has; `PagerService` hands its count in. Until then every entry is in view. */
  private apertureCount: () => number = () => Number.MAX_SAFE_INTEGER;

  /** Views (ADR-0089): the signals above are the ACTIVE view's layout; every other view's waits here as a slot. */
  private readonly _activeView = signal<string>(DEFAULT_VIEW_ID);
  private readonly _otherViews = signal<Record<string, ViewSlot>>({});
  readonly activeViewId = this._activeView.asReadonly();

  /** The band's pane ids, in order. */
  readonly band = this._band.asReadonly();
  /** The active entry's pane: the middle of the aperture. */
  readonly activeId = this._activeId.asReadonly();
  /** The active entry's index on the band. */
  readonly activeIndex = computed(() => this._band().indexOf(this._activeId()));
  /** The active entry's document -- Pia's focus document (§ 10.3); `null` while the band holds nothing. */
  readonly middlePath = computed(() => this._panes()[this._activeId()]?.active ?? null);
  /** The slider's wish for this view; `null` -- as many as fit. */
  readonly wanted = this._wanted.asReadonly();
  /** The columns he asked for with "open beside" in this view; `null` -- none. */
  readonly beside = this._beside.asReadonly();
  /** The widths he gave the columns of this view, for each number of columns. */
  readonly shares = this._shares.asReadonly();
  /** The band drawn as a node: one leaf, or a row of leaves. */
  readonly root = computed<PaneNode>(() => bandRoot(this._band()));
  /** The band's entries as leaves, in order. */
  readonly ring = computed<readonly PaneNode[]>(() => this._band().map((paneId): PaneNode => ({ kind: 'leaf', paneId })));
  /** The band index of the caret's pane; -1 when the caret is in a docked editor. */
  readonly ringFocus = computed(() => this._band().indexOf(this._focusedId()));

  /** Every pane: the band in order first, then the dock editors left -> right -> bottom. */
  readonly paneIds = computed(() => {
    const dock = this._dockPanes();
    return [...this._band(), ...DOCK_SIDES.map((side) => dock[side]).filter((id): id is string => id !== null)];
  });
  /** The caret's pane. */
  readonly focusedId = this._focusedId.asReadonly();
  readonly focusedPane = computed<PaneRecord | null>(() => this._panes()[this._focusedId()] ?? null);

  pane(id: string): PaneRecord | null {
    return this._panes()[id] ?? null;
  }

  /** The pane (if any) already showing `path` as a tab -- the caret's pane wins if it qualifies. */
  paneIdFor(path: string): string | null {
    const panes = this._panes();
    if (panes[this._focusedId()]?.tabs.includes(path)) {
      return this._focusedId();
    }
    return this.paneIds().find((id) => panes[id]?.tabs.includes(path)) ?? null;
  }

  /** `PagerService` hands in how many slots the aperture has, so a focus knows what is in view. */
  useApertureCount(count: () => number): void {
    this.apertureCount = count;
  }

  /** Whether `paneId` is a band entry the aperture shows just now. */
  inView(paneId: string): boolean {
    const band = this._band();
    return inAperture(band.indexOf(paneId), band.length, this.activeIndex(), this.apertureCount());
  }

  /**
   * The caret goes to `paneId` (a click or keystroke landing in its editor); the band does not move. A band
   * entry out of view cannot be clicked: a focus sent there (F6, a command) pulls it to the middle first.
   */
  focus(paneId: string): void {
    if (!this._panes()[paneId]) {
      return;
    }
    if (this._band().includes(paneId) && !this.inView(paneId)) {
      this._activeId.set(paneId);
    }
    this._focusedId.set(paneId);
  }

  /** Pulls the band until `paneId` stands in the middle; the caret stays where it is. No-op off the band. */
  setActive(paneId: string): void {
    if (this._band().includes(paneId)) {
      this._activeId.set(paneId);
    }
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
    const existing = this.paneIdFor(path);
    if (existing) {
      this.show(existing, path);
      return;
    }
    const focusedId = this._focusedId();
    const focused = this._panes()[focusedId];
    if (focused !== undefined && this.regionOf(focusedId) !== 'center') {
      this.mutatePanes((panes) => {
        panes[focusedId] = { ...focused, tabs: [...focused.tabs, path], active: path };
      });
      return;
    }
    const empty = this.emptyEntryFor(focusedId);
    if (empty !== null) {
      this.mutatePanes((panes) => {
        panes[empty] = { id: empty, tabs: [path], active: path };
      });
      this._activeId.set(empty);
      this._focusedId.set(empty);
      return;
    }
    const paneId = this.mintPane([path]);
    this.applyBand(enterAfter(this.bandState(), focusedId, paneId));
    this._focusedId.set(paneId);
  }

  /**
   * req-890: the open document `path` moves on the band to stand right after `anchorId`'s entry, which stays the
   * active one; the caret goes to `path`. Falls back to {@link open} when either is not on the band.
   */
  openAfter(anchorId: string, path: string): void {
    const paneId = this.paneIdFor(path);
    const band = this._band();
    if (paneId === null || paneId === anchorId || !band.includes(anchorId) || !band.includes(paneId)) {
      this.open(path);
      return;
    }
    this.applyBand(placedAfter(this.bandState(), anchorId, paneId));
    this._focusedId.set(paneId);
  }

  /** Activates `path` in `paneId` and gives that pane the caret; a band entry is pulled to the middle. */
  activate(paneId: string, path: string): void {
    const pane = this._panes()[paneId];
    if (!pane || !pane.tabs.includes(path)) {
      return;
    }
    this.mutatePanes((panes) => {
      panes[paneId] = { ...panes[paneId], active: path };
    });
    this.setActive(paneId);
    this._focusedId.set(paneId);
  }

  /**
   * A click on a tab (D-216): activates `path` in `paneId` and gives that pane the caret. A band entry in view
   * stays where it stands -- nothing on the band moves; only one out of view is pulled to the middle.
   */
  show(paneId: string, path: string): void {
    const pane = this._panes()[paneId];
    if (!pane || !pane.tabs.includes(path)) {
      return;
    }
    this.mutatePanes((panes) => {
      panes[paneId] = { ...panes[paneId], active: path };
    });
    this.focus(paneId);
  }

  /** Reorders `path` within its own pane's tab strip (a docked editor's strip). */
  reorder(paneId: string, path: string, toIndex: number): void {
    const pane = this._panes()[paneId];
    if (!pane) {
      return;
    }
    this.mutatePanes((panes) => {
      panes[paneId] = { ...pane, tabs: moveWithinArray(pane.tabs, path, toIndex) };
    });
  }

  /** The band's entry at `from` goes to `to` (the drag); the active entry stays active, so its neighbours change. */
  moveInBand(from: number, to: number): void {
    this.applyBand(moveInBand(this.bandState(), from, to));
  }

  /** A view's declared documents (req-743) lead the band in their order; the middle of them -- the left of two -- is active, with the caret. */
  leadBand(keys: readonly string[]): void {
    const lead = keys.map((key) => this._band().find((id) => this._panes()[id]?.tabs.includes(key)));
    const next = ledBand(this.bandState(), lead.filter((id): id is string => id !== undefined));
    this.applyBand(next);
    this._focusedId.set(this._activeId());
  }

  /** The slider's wish for this view; `null` -- as many as fit. */
  setWanted(count: number | null): void {
    this._wanted.set(count === null ? null : Math.max(1, Math.round(count)));
  }

  /** The columns asked for with "open beside"; under two there is nothing to keep. */
  setBeside(count: number | null): void {
    this._beside.set(count === null || count < 2 ? null : Math.round(count));
  }

  /** The widths `count` columns have from now on in this view; `null` -- equal. */
  setShares(count: number, shares: readonly number[] | null): void {
    this._shares.update(({ [count]: _before, ...rest }) => (shares === null ? rest : { ...rest, [count]: shares }));
  }

  /** Closes `path` in `paneId` only; an entry left empty leaves the band (the band's last one stays, empty). */
  closeInPane(paneId: string, path: string): void {
    const pane = this._panes()[paneId];
    if (!pane || !pane.tabs.includes(path)) {
      return;
    }
    const idx = pane.tabs.indexOf(path);
    const tabs = pane.tabs.filter((p) => p !== path);
    const active = pane.active === path ? (tabs[idx] ?? tabs[idx - 1] ?? null) : pane.active;
    this.mutatePanes((panes) => {
      panes[paneId] = { ...pane, tabs, active };
    });
    if (tabs.length === 0) {
      this.collapse(paneId);
    }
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
    const fromId = this.paneIdFor(path);
    if (!fromId || !this._panes()[toPaneId] || fromId === toPaneId) {
      if (fromId === toPaneId) {
        this.reorder(toPaneId, path, toIndex);
      }
      return;
    }
    this.closeInPane(fromId, path);
    if (this.regionOf(toPaneId) === 'center' && this._panes()[toPaneId]?.tabs.length === 0) {
      this.mutatePanes((panes) => {
        panes[toPaneId] = { id: toPaneId, tabs: [path], active: path };
      });
      this._activeId.set(toPaneId);
      this._focusedId.set(toPaneId);
      return;
    }
    if (this.regionOf(toPaneId) === 'center') {
      const paneId = this.mintPane([path]);
      this.applyBand(enterAfter(this.bandState(), toPaneId, paneId));
      this._focusedId.set(paneId);
      return;
    }
    this.mutatePanes((panes) => {
      const to = panes[toPaneId];
      const tabs = to.tabs.slice();
      tabs.splice(Math.max(0, Math.min(tabs.length, toIndex)), 0, path);
      panes[toPaneId] = { ...to, tabs, active: path };
    });
    this._focusedId.set(toPaneId);
  }


  // --- views (ADR-0089) ---------------------------------------------------

  /** Startup only: names the view the restored layout belongs to, without swapping anything. */
  setActiveViewId(id: string): void {
    this._activeView.set(id);
  }

  /** The ids of the views that hold a tab for `key` (the active one included). */
  viewsHolding(key: string): string[] {
    const ids: string[] = [];
    if (this.paneIds().some((id) => this._panes()[id]?.tabs.includes(key))) {
      ids.push(this._activeView());
    }
    for (const [id, slot] of Object.entries(this._otherViews())) {
      if (slotHolds(slot, key)) {
        ids.push(id);
      }
    }
    return ids;
  }

  /** Every tab key `viewId` holds, in pane order. */
  tabsOfView(viewId: string): string[] {
    if (viewId === this._activeView()) {
      return this.paneIds().flatMap((id) => this._panes()[id]?.tabs ?? []);
    }
    const slot = this._otherViews()[viewId];
    return slot === undefined ? [] : slotTabs(slot);
  }

  /** Every tab key any view holds. */
  allTabKeys(): Set<string> {
    const keys = new Set<string>();
    for (const id of [this._activeView(), ...Object.keys(this._otherViews())]) {
      for (const key of this.tabsOfView(id)) {
        keys.add(key);
      }
    }
    return keys;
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
    this._otherViews.update((views) => ({ ...views, [viewId]: slotAddTab(slot, key, () => this.mintId()) }));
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
    const parked = this.captureSlot();
    const next = this._otherViews()[to] ?? this.freshSlot();
    this._otherViews.update((views) => {
      const { [to]: _loaded, ...rest } = views;
      return { ...rest, [from]: parked };
    });
    this.loadSlot(next);
    this._activeView.set(to);
  }

  /** "Save current layout as a view": `newId` starts as a copy of the active layout (same documents, fresh pane ids). */
  cloneActiveViewTo(newId: string): void {
    const copy = slotRemapIds(this.captureSlot(), () => this.mintId());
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
    return this._dockPanes()[side];
  }

  /** Which region hosts `paneId`; `null` for an unknown id. */
  regionOf(paneId: string): PaneRegion | null {
    const dock = this._dockPanes();
    const side = DOCK_SIDES.find((s) => dock[s] === paneId);
    if (side !== undefined) {
      return `dock-${side}`;
    }
    return this._band().includes(paneId) ? 'center' : null;
  }

  /** The editor band's height for `side`, in px. */
  bandHeight(side: PaneDockSide): number {
    return this._bandHeights()[side];
  }

  /** Band-height splitter drag; clamped to the same bounds as a dock band. */
  setBandHeight(side: PaneDockSide, px: number): void {
    const clamped = Math.max(BAND_HEIGHT.min, Math.min(BAND_HEIGHT.max, px));
    this._bandHeights.update((h) => ({ ...h, [side]: clamped }));
  }

  /**
   * Moves `paneId` into `side`'s editor band. An occupant of that dock comes back to the band first -- a dock
   * hosts one editor, and no drag ever loses a pane. The moved pane ends with the caret.
   */
  detachToDock(paneId: string, side: PaneDockSide): void {
    const current = this.regionOf(paneId);
    if (current === null || current === `dock-${side}`) {
      return;
    }
    const occupant = this._dockPanes()[side];
    if (occupant !== null && occupant !== paneId) {
      this.reattachToCenter(occupant);
    }
    if (current === 'center') {
      this.leaveBandKeepingPane(paneId);
    } else {
      this._dockPanes.update((d) => ({ ...d, [dockSideOf(current)]: null }));
    }
    this._dockPanes.update((d) => ({ ...d, [side]: paneId }));
    this._focusedId.set(paneId);
  }

  /**
   * Moves a docked pane back to the band: it enters as a new document does -- right after the active entry,
   * active, with the caret -- or takes the place of the band's lone empty pane. Each of its tabs becomes an
   * entry of its own, the pane's active one first.
   */
  reattachToCenter(paneId: string): void {
    const region = this.regionOf(paneId);
    const pane = this._panes()[paneId];
    if (region === null || region === 'center' || pane === undefined) {
      return;
    }
    this._dockPanes.update((d) => ({ ...d, [dockSideOf(region)]: null }));
    const first = pane.active ?? pane.tabs[0] ?? null;
    const rest = pane.tabs.filter((t) => t !== first);
    this.mutatePanes((panes) => {
      panes[paneId] = { id: paneId, tabs: first === null ? [] : [first], active: first };
    });
    const empty = this.emptyEntryFor(null);
    if (empty !== null) {
      this._band.update((band) => band.map((id) => (id === empty ? paneId : id)));
      this.mutatePanes((panes) => {
        delete panes[empty];
      });
      this._activeId.set(paneId);
    } else {
      this.applyBand(enterAfterActive(this.bandState(), paneId));
    }
    let after = paneId;
    for (const tab of rest) {
      const id = this.mintPane([tab]);
      this.applyBand(enterAfter(this.bandState(), after, id));
      after = id;
    }
    this._activeId.set(paneId);
    this._focusedId.set(paneId);
  }

  /** View → Reset layout's editor half: every docked pane back to the band, band heights and column widths reset, the caret on the active entry. */
  resetRegions(): void {
    for (const side of DOCK_SIDES) {
      const id = this._dockPanes()[side];
      if (id !== null) {
        this.reattachToCenter(id);
      }
    }
    this._bandHeights.set({ left: BAND_HEIGHT.default, right: BAND_HEIGHT.default, bottom: BAND_HEIGHT.default });
    this._shares.set({});
    this._focusedId.set(this._activeId());
  }

  /** A file/folder rename or a *Save as* fork: re-points every pane's reference to `oldPath` at `newPath`. */
  renamePath(oldPath: string, newPath: string): void {
    this.mutatePanes((panes) => {
      for (const id of Object.keys(panes)) {
        const pane = panes[id];
        if (pane.tabs.includes(oldPath)) {
          panes[id] = {
            ...pane,
            tabs: pane.tabs.map((t) => (t === oldPath ? newPath : t)),
            active: pane.active === oldPath ? newPath : pane.active,
          };
        }
      }
    });
    this.mapOtherViews((slot) => slotRenameTab(slot, oldPath, newPath));
  }

  // --- session restore (ADR-0043) -------------------------------------

  /** The active view's layout, for `SessionService` to persist: the band, its active entry, the wish. */
  snapshot(): PaneLayoutSnapshot {
    return snapshotOfSlot(this.captureSlot());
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
    const slot = slotOfSnapshot(snap, keepPath, () => this.mintId());
    if (slot === null) {
      const taken = Object.values(this._otherViews()).flatMap((s) => slotPaneIds(s));
      this.loadSlot(emptySlot(taken.includes(FIRST_PANE_ID) ? this.mintId() : FIRST_PANE_ID, BAND_HEIGHT.default));
      if (taken.length === 0) {
        this.nextPaneNum = 2;
      }
      this.recomputeCounter();
      return false;
    }
    this.loadSlot(slot);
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
      const slot = slotOfSnapshot(snap, keepPath, () => this.mintId());
      if (slot !== null) {
        others[id] = slot;
      }
    }
    this._otherViews.set(others);
    this.recomputeCounter();
  }

  // --- internals ------------------------------------------------------

  private bandState(): BandState {
    return { band: this._band(), active: this.activeIndex() };
  }

  private applyBand(state: BandState): void {
    this._band.set(state.band);
    // One document left: nothing stands beside anything, and the next one opened normally must not bring it back.
    if (state.band.length <= 1) {
      this._beside.set(null);
    }
    const active = state.band[state.active];
    if (active !== undefined) {
      this._activeId.set(active);
    }
  }

  /** The band entry a new document may fill in place: the caret's entry when it is empty, else the lone empty pane of an empty band. */
  private emptyEntryFor(focusedId: string | null): string | null {
    const band = this._band();
    const panes = this._panes();
    if (focusedId !== null && band.includes(focusedId) && panes[focusedId]?.tabs.length === 0) {
      return focusedId;
    }
    return band.length === 1 && (panes[band[0]]?.tabs.length ?? 0) === 0 ? band[0] : null;
  }

  private mintId(): string {
    return `p${this.nextPaneNum++}`;
  }

  private mintPane(tabs: readonly string[]): string {
    const id = this.mintId();
    this.mutatePanes((panes) => {
      panes[id] = { id, tabs, active: tabs[0] ?? null };
    });
    return id;
  }

  /** `paneId` leaves the band (its record stays -- a docked pane lives on); the band's last entry is replaced by an empty pane. */
  private leaveBandKeepingPane(paneId: string): void {
    if (this._band().length <= 1) {
      const empty = this.mintPane([]);
      this._band.set([empty]);
      this._activeId.set(empty);
    } else {
      this.applyBand(leaveBand(this.bandState(), paneId));
    }
    if (this._focusedId() === paneId) {
      this._focusedId.set(this._activeId());
    }
  }

  /**
   * Removes `paneId` once its last tab is gone: a docked pane takes its band with it; a band entry leaves the
   * band -- the active one hands over to its right neighbour, at the end to its left (`leaveBand`) -- and the
   * band's last entry stays, empty. A caret that was there goes to the active entry.
   */
  private collapse(paneId: string): void {
    const region = this.regionOf(paneId);
    if (region !== null && region !== 'center') {
      this._dockPanes.update((d) => ({ ...d, [dockSideOf(region)]: null }));
    } else if (this._band().length <= 1) {
      return;
    } else {
      this.applyBand(leaveBand(this.bandState(), paneId));
    }
    this.mutatePanes((panes) => {
      delete panes[paneId];
    });
    if (this._focusedId() === paneId) {
      this._focusedId.set(this._activeId());
    }
  }

  private mutatePanes(fn: (panes: Record<string, PaneRecord>) => void): void {
    this._panes.update((current) => {
      const next = { ...current };
      fn(next);
      return next;
    });
  }

  private mapOtherViews(fn: (slot: ViewSlot) => ViewSlot): void {
    this._otherViews.update((views) => Object.fromEntries(Object.entries(views).map(([id, slot]) => [id, fn(slot)])));
  }

  private freshSlot(): ViewSlot {
    return emptySlot(this.mintId(), BAND_HEIGHT.default);
  }

  private captureSlot(): ViewSlot {
    return {
      band: this._band(),
      active: this._activeId(),
      panes: this._panes(),
      focusedId: this._focusedId(),
      dockPanes: this._dockPanes(),
      bandHeights: this._bandHeights(),
      wanted: this._wanted(),
      beside: this._beside(),
      shares: this._shares(),
    };
  }

  private loadSlot(slot: ViewSlot): void {
    this._band.set(slot.band);
    this._activeId.set(slot.active);
    this._panes.set(slot.panes);
    this._focusedId.set(slot.focusedId);
    this._dockPanes.set(slot.dockPanes);
    this._bandHeights.set(slot.bandHeights);
    this._wanted.set(slot.wanted);
    this._beside.set(slot.beside);
    this._shares.set(slot.shares);
  }

  /** Lifts the id counter past every pane id `snap` uses, before panes are minted for it. */
  private clearCounterPast(snap: PaneLayoutSnapshot): void {
    this.nextPaneNum = Math.max(this.nextPaneNum, ...snapshotPaneNums(snap).map((n) => n + 1));
  }

  /** The id counter must clear every pane of every view. */
  private recomputeCounter(): void {
    const slots = [this.captureSlot(), ...Object.values(this._otherViews())];
    const nums = slots.flatMap((s) => slotPaneIds(s)).map((id) => Number(id.replace(/^p/, '')) || 0);
    this.nextPaneNum = Math.max(1, ...nums, this.nextPaneNum - 1) + 1;
  }
}

function dockSideOf(region: PaneRegion): PaneDockSide {
  return region === 'dock-left' ? 'left' : region === 'dock-right' ? 'right' : 'bottom';
}
