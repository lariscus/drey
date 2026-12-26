import { readAreas, snapshotOfAreas, wishOf, type AreaSnapshot } from './area-snapshot';
import { firstArea } from './pane-areas';
import { bandRoot, readBand } from './pane-ring';
import { leafIds, type PaneNode } from './pane-tree';
import { readColumnShares, type ColumnShares } from './pager/column-shares';
import { currentArea, slotBand, type ViewSlot } from './view-slot';

/**
 * A view's layout as the session stores it (ADR-0043, ADR-0089, req-763), and the way back. Pure.
 *
 * Since req-763 `root` is written as the band -- one leaf, or a row of leaves in the band's order -- with the
 * active entry and the slider's wish beside it. A file written before holds a split tree; it is read as the
 * band once (`readBand`) and the next save writes the band. The extra fields are optional, so a file of
 * either age reads without an error, and an older build reading a newer file sees a row of panes.
 */

/** One editor pane's tab strip: an ordered subset of `EditorService`'s open paths, plus which is active. */
export interface PaneRecord {
  readonly id: string;
  readonly tabs: readonly string[];
  readonly active: string | null;
}

/** The three docks that can host an editor pane (same union as `DockSide` in `src/app/dock`). */
export type PaneDockSide = 'left' | 'right' | 'bottom';

/** One docked pane in the persisted layout: which pane, and the band height. */
export interface DockedPaneSnapshot {
  readonly paneId: string;
  readonly height: number;
}

export interface PaneLayoutSnapshot {
  /** The band as a row of leaves (req-763); a split tree in a file written before. */
  readonly root: PaneNode;
  readonly panes: Record<string, PaneRecord>;
  readonly focusedId: string;
  /** The docked editors; absent = no docked editors. */
  readonly dock?: Partial<Record<PaneDockSide, DockedPaneSnapshot>>;
  /** The active entry's pane id (req-763); absent = the entry holding the focused pane's document. */
  readonly active?: string;
  /** The slider's wish (req-763); absent = as many as fit. */
  readonly columns?: number;
  /** The columns asked for with "open beside"; absent = none. */
  readonly beside?: number;
  /** The slider's wish for more columns than the readable width fits; absent = none. */
  readonly narrow?: number;
  /** The widths he gave the columns, by the number of columns; absent = equal. */
  readonly shares?: ColumnShares;
  /**
   * The areas he divided the document area into (ADR-0156); absent = one, of which the four fields above speak. With
   * areas they repeat the area used last, for a build that knows only the row.
   */
  readonly areas?: readonly AreaSnapshot[];
}

export const DOCK_SIDES: readonly PaneDockSide[] = ['left', 'right', 'bottom'];

/** Band height bounds of a docked editor -- the bottom dock's own least is `BOTTOM_MIN_PX` (`src/app/dock/dock-fit.ts`). */
export const BAND_HEIGHT = { min: 140, max: 680, default: 280 } as const;

/** The layout of `slot` as the session stores it. */
export function snapshotOfSlot(slot: ViewSlot): PaneLayoutSnapshot {
  const dock: Partial<Record<PaneDockSide, DockedPaneSnapshot>> = {};
  const panes: Record<string, PaneRecord> = {};
  const band = slotBand(slot);
  const { active, wanted, beside, narrow, shares } = currentArea(slot);
  const areas = snapshotOfAreas(slot.areas);
  for (const id of band) {
    panes[id] = slot.panes[id] ?? { id, tabs: [], active: null };
  }
  for (const side of DOCK_SIDES) {
    const id = slot.dockPanes[side];
    if (id !== null && slot.panes[id] !== undefined) {
      dock[side] = { paneId: id, height: slot.bandHeights[side] };
      panes[id] = slot.panes[id];
    }
  }
  return {
    root: bandRoot(band),
    panes,
    focusedId: slot.focusedId,
    active,
    ...(Object.keys(dock).length > 0 ? { dock } : {}),
    ...(wanted !== null ? { columns: wanted } : {}),
    ...(beside !== null ? { beside } : {}),
    ...(narrow !== null ? { narrow } : {}),
    ...(Object.keys(shares).length > 0 ? { shares } : {}),
    ...(areas !== undefined ? { areas } : {}),
  };
}

/** Every pane number a snapshot uses, so a counter can clear them before it mints new ones. */
export function snapshotPaneNums(snap: PaneLayoutSnapshot): number[] {
  const ids = [
    ...leafIds(snap.root),
    ...Object.keys(snap.panes ?? {}),
    ...DOCK_SIDES.map((side) => snap.dock?.[side]?.paneId).filter((id): id is string => typeof id === 'string'),
  ];
  return ids.map((id) => Number(id.replace(/^p/, '')) || 0);
}

/**
 * Rebuilds a slot from a persisted snapshot. `keepPath` is asked for every tab -- one that no longer resolves
 * is dropped, and a pane left with no tab leaves the band. A dock entry that is no longer valid (its pane is
 * on the band, unknown, used twice, or lost its last tab) is dropped. `mint` names the panes a
 * split tree's extra tabs get; it must not repeat an id of the snapshot. `null` when nothing is left.
 */
export function slotOfSnapshot(
  snap: PaneLayoutSnapshot,
  keepPath: (path: string) => boolean,
  mint: () => string,
): ViewSlot | null {
  const kept: Record<string, PaneRecord> = {};
  for (const [id, src] of Object.entries(snap.panes ?? {})) {
    const tabs = (src?.tabs ?? []).filter(keepPath);
    kept[id] = { id, tabs, active: tabs.includes(src?.active ?? '') ? src.active : (tabs[0] ?? null) };
  }
  const read = readBand(snap.root, kept, mint);
  const panes: Record<string, PaneRecord> = { ...read.panes };
  const used = new Set<string>(leafIds(snap.root));
  const dockPanes: Record<PaneDockSide, string | null> = { left: null, right: null, bottom: null };
  const bandHeights: Record<PaneDockSide, number> = {
    left: BAND_HEIGHT.default,
    right: BAND_HEIGHT.default,
    bottom: BAND_HEIGHT.default,
  };
  for (const side of DOCK_SIDES) {
    const entry = snap.dock?.[side];
    const id = entry?.paneId;
    const pane = typeof id === 'string' && !used.has(id) ? kept[id] : undefined;
    if (pane === undefined || pane.tabs.length === 0) {
      continue;
    }
    panes[pane.id] = pane;
    used.add(pane.id);
    dockPanes[side] = pane.id;
    const raw = Number(entry?.height);
    bandHeights[side] = Number.isFinite(raw) ? Math.max(BAND_HEIGHT.min, Math.min(BAND_HEIGHT.max, raw)) : BAND_HEIGHT.default;
  }
  const docked = DOCK_SIDES.map((side) => dockPanes[side]).filter((id): id is string => id !== null);
  if (read.band.length === 0 && docked.length === 0) {
    return null;
  }
  let band = read.band;
  if (band.length === 0) {
    const empty = mint();
    panes[empty] = { id: empty, tabs: [], active: null };
    band = [empty];
  }
  const active = pickActive(snap, band);
  const focusedId = band.includes(snap.focusedId) || docked.includes(snap.focusedId) ? snap.focusedId : active;
  const areas = readAreas(snap.areas, band) ?? [
    { ...firstArea(band, active), wanted: wishOf(snap.columns), beside: wishOf(snap.beside), narrow: wishOf(snap.narrow), shares: readColumnShares(snap.shares) },
  ];
  const last = areas.find((area) => area.band.includes(focusedId)) ?? areas.find((area) => area.band.includes(active));
  return { areas, used: last === undefined ? [] : [last.id], panes, focusedId, dockPanes, bandHeights };
}

/** The stored active entry, else the focused pane when it is on the band, else the first entry. */
function pickActive(snap: PaneLayoutSnapshot, band: readonly string[]): string {
  if (typeof snap.active === 'string' && band.includes(snap.active)) {
    return snap.active;
  }
  return band.includes(snap.focusedId) ? snap.focusedId : band[0];
}
