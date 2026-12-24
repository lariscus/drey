import { firstArea, type PaneArea } from './pane-areas';
import type { PaneDockSide, PaneRecord } from './pane-snapshot';

/**
 * One view's editor layout (ADR-0089, ADR-0156): the areas of the document area, each a band with one pane and one
 * document to each entry, the pane with the caret and the docked editors. `PaneService` holds the active view's slot in a
 * signal and every other view's as a plain value; the edits are in `slot-edits.ts` and `slot-docks.ts`.
 *
 * There is always an area, and a band is never empty: with no document open the one area holds one pane without a tab,
 * which the next document fills.
 */
export interface ViewSlot {
  /** Column by column from the left, each from the top. */
  readonly areas: readonly PaneArea[];
  /** The ids of the areas, from the last used on; one he did not use yet may be missing. */
  readonly used: readonly string[];
  readonly panes: Record<string, PaneRecord>;
  /** The pane with the caret: an entry of a band or a docked editor. */
  readonly focusedId: string;
  readonly dockPanes: Record<PaneDockSide, string | null>;
  readonly bandHeights: Record<PaneDockSide, number>;
}

const SIDES: readonly PaneDockSide[] = ['left', 'right', 'bottom'];

/** A slot with one empty pane on the band. */
export function emptySlot(paneId: string, bandHeight: number): ViewSlot {
  return {
    areas: [firstArea([paneId], paneId)],
    used: [],
    panes: { [paneId]: { id: paneId, tabs: [], active: null } },
    focusedId: paneId,
    dockPanes: { left: null, right: null, bottom: null },
    bandHeights: { left: bandHeight, right: bandHeight, bottom: bandHeight },
  };
}

/** The entries of all bands, in the order of the areas. */
export const slotBand = (slot: ViewSlot): string[] => slot.areas.flatMap(({ band }) => band);

/** The area `paneId` stands in; undefined for a docked editor. */
export const areaOfPane = (slot: ViewSlot, paneId: string): PaneArea | undefined => slot.areas.find(({ band }) => band.includes(paneId));

/** The area with the caret, else the one used last. */
export function currentArea(slot: ViewSlot): PaneArea {
  return areaOfPane(slot, slot.focusedId) ?? slot.areas.find(({ id }) => id === slot.used[0]) ?? slot.areas[0];
}

/** Every pane id of the slot: the bands, then the docked editors. */
export function slotPaneIds(slot: ViewSlot): string[] {
  return [...slotBand(slot), ...SIDES.map((s) => slot.dockPanes[s]).filter((id): id is string => id !== null)];
}

/** Every tab key the slot holds (a key sits in one pane of a slot at most). */
export function slotTabs(slot: ViewSlot): string[] {
  return slotPaneIds(slot).flatMap((id) => slot.panes[id]?.tabs ?? []);
}

export function slotHolds(slot: ViewSlot, key: string): boolean {
  return slotPaneIds(slot).some((id) => slot.panes[id]?.tabs.includes(key) === true);
}

/** The dock that hosts `paneId` as its editor; `null` on the band or for an unknown pane. */
export function dockSideOf(dockPanes: ViewSlot['dockPanes'], paneId: string): PaneDockSide | null {
  return SIDES.find((side) => dockPanes[side] === paneId) ?? null;
}

/** Whether `area` holds nothing but its empty pane. */
export function isEmptyArea(slot: ViewSlot, area: PaneArea): boolean {
  return area.band.length === 1 && (slot.panes[area.band[0]]?.tabs.length ?? 0) === 0;
}

/** Re-points `oldKey` at `newKey` in every pane of the slot (a file rename). */
export function slotRenameTab(slot: ViewSlot, oldKey: string, newKey: string): ViewSlot {
  if (!slotHolds(slot, oldKey)) {
    return slot;
  }
  const panes: Record<string, PaneRecord> = {};
  for (const [id, pane] of Object.entries(slot.panes)) {
    panes[id] = {
      ...pane,
      tabs: pane.tabs.map((t) => (t === oldKey ? newKey : t)),
      active: pane.active === oldKey ? newKey : pane.active,
    };
  }
  return { ...slot, panes };
}

/**
 * A copy of the slot under fresh pane ids (they stay unique across views, so a mounted pane never mistakes
 * another view's pane for its own).
 */
export function slotRemapIds(slot: ViewSlot, newPaneId: () => string): ViewSlot {
  const paneMap = new Map<string, string>();
  const mapPane = (id: string): string => {
    let to = paneMap.get(id);
    if (to === undefined) {
      to = newPaneId();
      paneMap.set(id, to);
    }
    return to;
  };
  const areas = slot.areas.map((area) => ({ ...area, band: area.band.map(mapPane), active: mapPane(area.active) }));
  const panes: Record<string, PaneRecord> = {};
  for (const id of slotPaneIds(slot)) {
    const to = mapPane(id);
    panes[to] = { ...slot.panes[id], id: to };
  }
  const dockPanes = { left: null, right: null, bottom: null } as Record<PaneDockSide, string | null>;
  for (const s of SIDES) {
    const id = slot.dockPanes[s];
    dockPanes[s] = id === null ? null : mapPane(id);
  }
  return { areas, used: slot.used, panes, focusedId: mapPane(slot.focusedId), dockPanes, bandHeights: { ...slot.bandHeights } };
}
