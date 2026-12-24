import { newId, withNewArea, withoutArea, type AreaSide, type PaneArea } from './pane-areas';
import { enterAfter, leaveBand, ledBand, moveInBand, placedAfter, type BandState } from './pane-band';
import type { PaneRecord } from './pane-snapshot';
import { moveWithinArray } from './pane-tree';
import { areaOfPane, currentArea, dockSideOf, isEmptyArea, slotHolds, slotPaneIds, type ViewSlot } from './view-slot';

/**
 * What a click, a key or a command does to a {@link ViewSlot}: opening, showing, moving and closing a document, and
 * dividing an area. Pure; `PaneService` holds the slot and applies them. `mint` names a new pane, `inView` says whether a
 * pane is on the screen.
 */
export type Mint = () => string;
export type InView = (paneId: string) => boolean;

const bandState = (area: PaneArea): BandState => ({ band: area.band, active: area.band.indexOf(area.active) });

export function withArea(slot: ViewSlot, area: PaneArea): ViewSlot {
  return { ...slot, areas: slot.areas.map((other) => (other.id === area.id ? area : other)) };
}

const usedNow = (slot: ViewSlot, areaId: string): ViewSlot =>
  slot.used[0] === areaId ? slot : { ...slot, used: [areaId, ...slot.used.filter((id) => id !== areaId)] };

/** The caret goes to `paneId`; its area is the one used last. */
export function caretIn(slot: ViewSlot, paneId: string): ViewSlot {
  const area = areaOfPane(slot, paneId);
  return { ...(area === undefined ? slot : usedNow(slot, area.id)), focusedId: paneId };
}

export function withPane(slot: ViewSlot, pane: PaneRecord): ViewSlot {
  return { ...slot, panes: { ...slot.panes, [pane.id]: pane } };
}

export function withoutPane(slot: ViewSlot, paneId: string): ViewSlot {
  const { [paneId]: _gone, ...panes } = slot.panes;
  return { ...slot, panes };
}

/** A new pane holding `key` alone (`null`: an empty one). */
export const lonePane = (id: string, key: string | null): PaneRecord => ({ id, tabs: key === null ? [] : [key], active: key });

function withBand(slot: ViewSlot, area: PaneArea, { band, active }: BandState): ViewSlot {
  // One document left: nothing stands beside anything, and the next one opened normally must not bring it back.
  return withArea(slot, { ...area, band, active: band[active] ?? area.active, beside: band.length <= 1 ? null : area.beside });
}

/** `paneId`, whose record is there already, enters the band of `anchor` after it (else the current one, after its active entry) and is the active one. */
export function enterBand(slot: ViewSlot, anchor: string, paneId: string): ViewSlot {
  const area = areaOfPane(slot, anchor) ?? currentArea(slot);
  return withBand(slot, area, enterAfter(bandState(area), anchor, paneId));
}

/** The entry a new document may fill in place: the caret's when it is empty, else the lone empty pane of the current area. */
export function emptyEntry(slot: ViewSlot, focusedId: string | null): string | null {
  if (focusedId !== null && areaOfPane(slot, focusedId) !== undefined && slot.panes[focusedId]?.tabs.length === 0) {
    return focusedId;
  }
  const area = currentArea(slot);
  return isEmptyArea(slot, area) ? area.band[0] : null;
}

/** The pane (if any) that holds `key` as a tab; the caret's pane wins. */
export function paneHolding(slot: ViewSlot, key: string): string | null {
  if (slot.panes[slot.focusedId]?.tabs.includes(key)) {
    return slot.focusedId;
  }
  return slotPaneIds(slot).find((id) => slot.panes[id]?.tabs.includes(key)) ?? null;
}

/** The caret goes to `paneId`. A band entry out of view is pulled to the middle first; one in view stands where it is. */
export function focusPane(slot: ViewSlot, paneId: string, inView: InView): ViewSlot {
  if (!slot.panes[paneId]) {
    return slot;
  }
  return caretIn(inView(paneId) ? slot : pullTo(slot, paneId), paneId);
}

/** Pulls the band of `paneId` until it stands in the middle; the caret stays. */
export function pullTo(slot: ViewSlot, paneId: string): ViewSlot {
  const area = areaOfPane(slot, paneId);
  return area === undefined ? slot : withArea(usedNow(slot, area.id), { ...area, active: paneId });
}

/** `key` is the tab `paneId` shows; null when the pane does not hold it. */
function withTabShown(slot: ViewSlot, paneId: string, key: string): ViewSlot | null {
  const pane = slot.panes[paneId];
  return pane?.tabs.includes(key) ? withPane(slot, { ...pane, active: key }) : null;
}

/** Shows `key` in `paneId` with the caret there; an entry in view stands where it is. */
export function showTab(slot: ViewSlot, paneId: string, key: string, inView: InView): ViewSlot {
  const shown = withTabShown(slot, paneId, key);
  return shown === null ? slot : focusPane(shown, paneId, inView);
}

/** Shows `key` in `paneId` with the caret there; a band entry is pulled to the middle. */
export function activateTab(slot: ViewSlot, paneId: string, key: string): ViewSlot {
  const shown = withTabShown(slot, paneId, key);
  return shown === null ? slot : caretIn(pullTo(shown, paneId), paneId);
}

/** Opens `key`: shown where it stands, else a new entry after the caret's (in a docked editor a tab of it). */
export function openTab(slot: ViewSlot, key: string, inView: InView, mint: Mint): ViewSlot {
  const existing = paneHolding(slot, key);
  if (existing !== null) {
    return showTab(slot, existing, key, inView);
  }
  const focused = slot.panes[slot.focusedId];
  if (focused !== undefined && dockSideOf(slot.dockPanes, focused.id) !== null) {
    return withPane(slot, { ...focused, tabs: [...focused.tabs, key], active: key });
  }
  const empty = emptyEntry(slot, slot.focusedId);
  if (empty !== null) {
    return caretIn(pullTo(withPane(slot, lonePane(empty, key)), empty), empty);
  }
  return enterNew(slot, slot.focusedId, key, mint);
}

/** Adds `key` to a view that is not shown, as a document opened there. No-op when it is held already. */
export function slotAddTab(slot: ViewSlot, key: string, mint: Mint): ViewSlot {
  if (slotHolds(slot, key)) {
    return slot;
  }
  const empty = emptyEntry(slot, null);
  return empty === null ? enterNew(slot, slot.focusedId, key, mint) : caretIn(pullTo(withPane(slot, lonePane(empty, key)), empty), empty);
}

/** `key` enters the band in a pane of its own after `anchor`, active and with the caret. */
function enterNew(slot: ViewSlot, anchor: string, key: string, mint: Mint): ViewSlot {
  const paneId = mint();
  return caretIn(enterBand(withPane(slot, lonePane(paneId, key)), anchor, paneId), paneId);
}

/** The open document `key` moves to stand right after `anchorId`, which stays the active one; the caret goes to `key`. Null when they do not share an area. */
export function openTabAfter(slot: ViewSlot, anchorId: string, key: string): ViewSlot | null {
  const paneId = paneHolding(slot, key);
  const area = areaOfPane(slot, anchorId);
  if (paneId === null || paneId === anchorId || area === undefined || !area.band.includes(paneId)) {
    return null;
  }
  return caretIn(withBand(slot, area, placedAfter(bandState(area), anchorId, paneId)), paneId);
}

/** Reorders `key` within the strip of `paneId` (a docked editor's). */
export function reorderTab(slot: ViewSlot, paneId: string, key: string, toIndex: number): ViewSlot {
  const pane = slot.panes[paneId];
  return pane === undefined ? slot : withPane(slot, { ...pane, tabs: moveWithinArray(pane.tabs, key, toIndex) });
}

/** The entry at `from` of the area `areaId` goes to `to`; the active one stays active. */
export function moveEntry(slot: ViewSlot, areaId: string, from: number, to: number): ViewSlot {
  const area = slot.areas.find(({ id }) => id === areaId);
  return area === undefined ? slot : withBand(slot, area, moveInBand(bandState(area), from, to));
}

/** `keys` lead the band of the current area in their order; the middle of them is active, with the caret. */
export function leadWith(slot: ViewSlot, keys: readonly string[]): ViewSlot {
  const area = currentArea(slot);
  const lead = keys.map((key) => area.band.find((id) => slot.panes[id]?.tabs.includes(key)));
  const next = withBand(slot, area, ledBand(bandState(area), lead.filter((id): id is string => id !== undefined)));
  return caretIn(next, currentArea({ ...next, focusedId: area.active }).active);
}

/** Divides the area of `paneId`: that document goes to a new area right of it, which takes `part` of its width, with the caret. */
export function divideAt(slot: ViewSlot, paneId: string, part: number): ViewSlot {
  return divideOwn(slot, paneId, 'right', part);
}

/** The same downward: the new area stands below, in the same column, and has half of the height. */
export function divideDownAt(slot: ViewSlot, paneId: string): ViewSlot {
  return divideOwn(slot, paneId, 'down');
}

function divideOwn(slot: ViewSlot, paneId: string, side: AreaSide, part?: number): ViewSlot {
  const area = areaOfPane(slot, paneId);
  return area === undefined || area.band.length < 2 ? slot : ownAreaAt(slot, leaveArea(slot, paneId), paneId, { area: area.id, side, part });
}

/** Where a tab goes: into the row of an area, before the entry at `index`, or to a new area at a side of one. */
export type TabPlace = { readonly area: string; readonly index: number } | AreaEdge;

export interface AreaEdge {
  readonly area: string;
  readonly side: AreaSide;
  /** The part of the size the new area takes; half without. */
  readonly part?: number;
}

/**
 * Moves the tab `key` to `place`, with the caret. A document of an area keeps its pane; a docked editor's gets one. The
 * area it leaves goes with its last document. Within its own row it only changes its place and the caret stays.
 */
export function moveTabTo(slot: ViewSlot, key: string, place: TabPlace, mint: Mint): ViewSlot {
  const fromId = paneHolding(slot, key);
  const target = slot.areas.find(({ id }) => id === place.area);
  if (fromId === null || target === undefined) {
    return slot;
  }
  const source = areaOfPane(slot, fromId);
  if (source === target) {
    const from = target.band.indexOf(fromId);
    return 'side' in place ? divideOwn(slot, fromId, place.side, place.part) : moveEntry(slot, target.id, from, place.index > from ? place.index - 1 : place.index);
  }
  const paneId = source === undefined ? mint() : fromId;
  const left = source === undefined ? withPane(closeTabIn(slot, fromId, key), lonePane(paneId, key)) : leaveArea(slot, fromId);
  if (isEmptyArea(left, target)) {
    return caretIn(withArea(withoutPane(left, target.band[0]), { ...target, band: [paneId], active: paneId }), paneId);
  }
  if ('side' in place) {
    return ownAreaAt(slot, left, paneId, place);
  }
  // The area may have grown by the room of the one that is gone.
  const area = left.areas.find(({ id }) => id === target.id) ?? target;
  const band = [...area.band.slice(0, place.index), paneId, ...area.band.slice(place.index)];
  return caretIn(withArea(left, { ...area, band, active: paneId }), paneId);
}

/**
 * `paneId`, which left its place in `before`, gets an area of its own. Its id was no area's in `before` either: what is
 * drawn for the areas that stay is not taken out and put in again. The area it stands beside has no pair *open beside* then.
 */
function ownAreaAt(before: ViewSlot, left: ViewSlot, paneId: string, edge: AreaEdge): ViewSlot {
  const divided = left.areas.map((area) => (area.id === edge.area ? { ...area, beside: null } : area));
  return caretIn({ ...left, areas: withNewArea(divided, paneId, { ...edge, id: newId(before.areas) }) }, paneId);
}

/**
 * Closes `key` in `paneId` only. A pane left empty leaves the layout, with its last document its area too; the last area
 * stays, empty, and so does `keptArea`.
 */
export function closeTabIn(slot: ViewSlot, paneId: string, key: string, keptArea: string | null = null): ViewSlot {
  const pane = slot.panes[paneId];
  if (!pane?.tabs.includes(key)) {
    return slot;
  }
  const at = pane.tabs.indexOf(key);
  const tabs = pane.tabs.filter((tab) => tab !== key);
  const active = pane.active === key ? (tabs[at] ?? tabs[at - 1] ?? null) : pane.active;
  const next = withPane(slot, { ...pane, tabs, active });
  return tabs.length === 0 ? withoutEmpty(next, paneId, keptArea) : next;
}

/** Removes `key` from a view that is not shown. */
export function slotRemoveTab(slot: ViewSlot, key: string): ViewSlot {
  return slotPaneIds(slot).reduce((next, paneId) => closeTabIn(next, paneId, key), slot);
}

/** The empty pane `paneId` leaves the layout; the last area and `keptArea` keep theirs. */
export function withoutEmpty(slot: ViewSlot, paneId: string, keptArea: string | null): ViewSlot {
  const side = dockSideOf(slot.dockPanes, paneId);
  if (side !== null) {
    return caretHome(withoutPane({ ...slot, dockPanes: { ...slot.dockPanes, [side]: null } }, paneId), paneId, null);
  }
  const area = areaOfPane(slot, paneId);
  if (area?.band.length === 1 && (slot.areas.length === 1 || area.id === keptArea)) {
    return slot;
  }
  return withoutPane(leaveArea(slot, paneId), paneId);
}

/**
 * `paneId` leaves its band, its record stays: the active entry hands over to its right neighbour, at the end to its left
 * (`leaveBand`). An area left without a document is gone. A caret that was there goes to the active entry, or to the area
 * that takes the room. Not for the one pane of the last area.
 */
function leaveArea(slot: ViewSlot, paneId: string): ViewSlot {
  const area = areaOfPane(slot, paneId);
  if (area === undefined) {
    return slot;
  }
  if (area.band.length > 1) {
    return caretHome(withBand(slot, area, leaveBand(bandState(area), paneId)), paneId, area.id);
  }
  const { areas, heir } = withoutArea(slot.areas, area.id);
  return caretHome({ ...slot, areas, used: slot.used.filter((id) => id !== area.id) }, paneId, heir);
}

/** The caret of a pane that left its place stands on the active entry of `areaId`, of the current area for `null`. */
function caretHome(slot: ViewSlot, leftPane: string, areaId: string | null): ViewSlot {
  if (slot.focusedId !== leftPane) {
    return slot;
  }
  const home = slot.areas.find(({ id }) => id === areaId) ?? currentArea(slot);
  return caretIn(slot, home.active);
}

/** `paneId` leaves its area, its record stays (it goes to a dock); the last document's place is taken by an empty pane. */
export function liftOffBand(slot: ViewSlot, paneId: string, mint: Mint): ViewSlot {
  const area = areaOfPane(slot, paneId);
  if (area === undefined || area.band.length > 1 || slot.areas.length > 1) {
    return leaveArea(slot, paneId);
  }
  const empty = mint();
  return caretHome(withArea(withPane(slot, lonePane(empty, null)), { ...area, band: [empty], active: empty }), paneId, area.id);
}

/**
 * Moves `key` to `toPaneId` (the tab drag across strips): into a docked editor at `toIndex` in its strip; onto a band
 * entry as an entry of its own right after that one (an empty entry takes it in place), active with the caret. A pane
 * the move empties leaves the layout.
 */
export function moveTab(slot: ViewSlot, key: string, toPaneId: string, toIndex: number, mint: Mint): ViewSlot {
  const fromId = paneHolding(slot, key);
  if (fromId === toPaneId) {
    return reorderTab(slot, toPaneId, key, toIndex);
  }
  if (fromId === null || !slot.panes[toPaneId]) {
    return slot;
  }
  const without = closeTabIn(slot, fromId, key);
  const to = without.panes[toPaneId];
  if (dockSideOf(without.dockPanes, toPaneId) !== null) {
    const tabs = to.tabs.slice();
    tabs.splice(Math.max(0, Math.min(tabs.length, toIndex)), 0, key);
    return { ...withPane(without, { ...to, tabs, active: key }), focusedId: toPaneId };
  }
  if (to.tabs.length === 0) {
    return caretIn(pullTo(withPane(without, lonePane(toPaneId, key)), toPaneId), toPaneId);
  }
  return enterNew(without, toPaneId, key, mint);
}
