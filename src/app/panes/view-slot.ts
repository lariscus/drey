import { enterAfter, leaveBand } from './pane-band';
import type { PaneDockSide, PaneRecord } from './pane-snapshot';
import type { ColumnShares } from './pager/column-shares';

/**
 * One view's editor layout (ADR-0089, req-763): the band of the document area -- one pane and one document
 * to each entry, in order -- its active entry (the middle of the aperture), the pane with the caret, the
 * docked editors, and the count of columns the owner wished for. `PaneService` holds the active view's slot
 * in signals and every other view's slot as a plain value of this shape; the functions below are the pure
 * edits on an inactive slot ("Show this tab in", deleting a view, a rename).
 *
 * The band is never empty: with no document open it holds one pane without a tab, which the next document
 * fills.
 */
export interface ViewSlot {
  readonly band: readonly string[];
  /** The active entry's pane id: the middle of the aperture. */
  readonly active: string;
  readonly panes: Record<string, PaneRecord>;
  /** The pane with the caret: an entry of the band or a docked editor. */
  readonly focusedId: string;
  readonly dockPanes: Record<PaneDockSide, string | null>;
  readonly bandHeights: Record<PaneDockSide, number>;
  /** The slider's wish; `null` -- as many as fit. */
  readonly wanted: number | null;
  /** The columns asked for with "open beside"; `null` -- none. */
  readonly beside: number | null;
  /** The widths he gave the columns, for each number of them; a number without is equal columns. */
  readonly shares: ColumnShares;
}

const SIDES: readonly PaneDockSide[] = ['left', 'right', 'bottom'];

/** A slot with one empty pane on the band. */
export function emptySlot(paneId: string, bandHeight: number): ViewSlot {
  return {
    band: [paneId],
    active: paneId,
    panes: { [paneId]: { id: paneId, tabs: [], active: null } },
    focusedId: paneId,
    dockPanes: { left: null, right: null, bottom: null },
    bandHeights: { left: bandHeight, right: bandHeight, bottom: bandHeight },
    wanted: null,
    beside: null,
    shares: {},
  };
}

/** Every pane id of the slot: the band, then the docked editors. */
export function slotPaneIds(slot: ViewSlot): string[] {
  return [...slot.band, ...SIDES.map((s) => slot.dockPanes[s]).filter((id): id is string => id !== null)];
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

/** Whether the band holds nothing but its empty pane. */
export function bandIsEmpty(slot: ViewSlot): boolean {
  return slot.band.length === 1 && (slot.panes[slot.band[0]]?.tabs.length ?? 0) === 0;
}

/**
 * Adds `key` to the slot's band as a document opened there: right after the caret's entry (else the active one), active and with
 * the caret; the empty pane of an empty band takes it. `mint` names a new pane. No-op when it is held already.
 */
export function slotAddTab(slot: ViewSlot, key: string, mint: () => string): ViewSlot {
  if (slotHolds(slot, key)) {
    return slot;
  }
  if (bandIsEmpty(slot)) {
    const id = slot.band[0];
    return { ...slot, active: id, focusedId: id, panes: { ...slot.panes, [id]: { id, tabs: [key], active: key } } };
  }
  const id = mint();
  const entered = enterAfter({ band: slot.band, active: slot.band.indexOf(slot.active) }, slot.focusedId, id);
  return {
    ...slot,
    band: entered.band,
    active: id,
    focusedId: id,
    panes: { ...slot.panes, [id]: { id, tabs: [key], active: key } },
  };
}

/** Removes `key` from the slot; an entry left empty leaves the band (the band's last one stays, empty), a docked editor its dock. */
export function slotRemoveTab(slot: ViewSlot, key: string): ViewSlot {
  let next = slot;
  for (const id of slotPaneIds(slot)) {
    const pane = next.panes[id];
    if (pane === undefined || !pane.tabs.includes(key)) {
      continue;
    }
    const idx = pane.tabs.indexOf(key);
    const tabs = pane.tabs.filter((t) => t !== key);
    const active = pane.active === key ? (tabs[idx] ?? tabs[idx - 1] ?? null) : pane.active;
    next = { ...next, panes: { ...next.panes, [id]: { ...pane, tabs, active } } };
    if (tabs.length === 0) {
      next = dropEmptyPane(next, id);
    }
  }
  if (next.panes[next.focusedId] === undefined) {
    next = { ...next, focusedId: next.active };
  }
  return next;
}

function dropEmptyPane(slot: ViewSlot, id: string): ViewSlot {
  const dockSide = dockSideOf(slot.dockPanes, id);
  const { [id]: _gone, ...rest } = slot.panes;
  if (dockSide !== null) {
    return { ...slot, panes: rest, dockPanes: { ...slot.dockPanes, [dockSide]: null } };
  }
  if (slot.band.length <= 1) {
    return slot;
  }
  const left = leaveBand({ band: slot.band, active: slot.band.indexOf(slot.active) }, id);
  return { ...slot, panes: rest, band: left.band, active: left.band[left.active] };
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
  const band = slot.band.map(mapPane);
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
  const active = paneMap.get(slot.active) ?? band[0];
  return {
    band,
    active,
    panes,
    focusedId: paneMap.get(slot.focusedId) ?? active,
    dockPanes,
    bandHeights: { ...slot.bandHeights },
    wanted: slot.wanted,
    beside: slot.beside,
    shares: slot.shares,
  };
}
