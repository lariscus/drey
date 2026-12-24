import { enterAfter, leaveBand, ledBand, moveInBand, placedAfter, type BandState } from './pane-band';
import type { PaneRecord } from './pane-snapshot';
import { moveWithinArray } from './pane-tree';
import { bandIsEmpty, dockSideOf, slotPaneIds, type ViewSlot } from './view-slot';

/**
 * The edits of the layout that is shown: opening, showing, moving and closing a document in a {@link ViewSlot}. Pure;
 * `PaneService` holds the slot and applies them. `mint` names a new pane, `inView` says whether a pane is on the screen.
 */
export type Mint = () => string;
export type InView = (paneId: string) => boolean;

const bandState = (slot: ViewSlot): BandState => ({ band: slot.band, active: slot.band.indexOf(slot.active) });

export function withPane(slot: ViewSlot, pane: PaneRecord): ViewSlot {
  return { ...slot, panes: { ...slot.panes, [pane.id]: pane } };
}

export function withoutPane(slot: ViewSlot, paneId: string): ViewSlot {
  const { [paneId]: _gone, ...panes } = slot.panes;
  return { ...slot, panes };
}

/** A new pane holding `key` alone (`null`: an empty one). */
export const lonePane = (id: string, key: string | null): PaneRecord => ({ id, tabs: key === null ? [] : [key], active: key });

function withBand(slot: ViewSlot, { band, active }: BandState): ViewSlot {
  // One document left: nothing stands beside anything, and the next one opened normally must not bring it back.
  return { ...slot, band, active: band[active] ?? slot.active, beside: band.length <= 1 ? null : slot.beside };
}

/** `paneId`, whose record is there already, enters the band after `anchor` (else after the active entry) and is the active one. */
export function enterBand(slot: ViewSlot, anchor: string, paneId: string): ViewSlot {
  return withBand(slot, enterAfter(bandState(slot), anchor, paneId));
}

/** The band entry a new document may fill in place: the caret's entry when it is empty, else the lone empty pane of an empty band. */
export function emptyEntry(slot: ViewSlot, focusedId: string | null): string | null {
  if (focusedId !== null && slot.band.includes(focusedId) && slot.panes[focusedId]?.tabs.length === 0) {
    return focusedId;
  }
  return bandIsEmpty(slot) ? slot.band[0] : null;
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
  const pulls = slot.band.includes(paneId) && !inView(paneId);
  return { ...slot, active: pulls ? paneId : slot.active, focusedId: paneId };
}

/** Pulls the band until `paneId` stands in the middle; the caret stays. */
export function pullTo(slot: ViewSlot, paneId: string): ViewSlot {
  return slot.band.includes(paneId) ? { ...slot, active: paneId } : slot;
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
  return shown === null ? slot : { ...pullTo(shown, paneId), focusedId: paneId };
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
    return { ...withPane(slot, lonePane(empty, key)), active: empty, focusedId: empty };
  }
  return enterNew(slot, slot.focusedId, key, mint);
}

/** `key` enters the band in a pane of its own after `anchor`, active and with the caret. */
function enterNew(slot: ViewSlot, anchor: string, key: string, mint: Mint): ViewSlot {
  const paneId = mint();
  return { ...enterBand(withPane(slot, lonePane(paneId, key)), anchor, paneId), focusedId: paneId };
}

/** The open document `key` moves to stand right after `anchorId`, which stays the active one; the caret goes to `key`. */
export function openTabAfter(slot: ViewSlot, anchorId: string, key: string): ViewSlot | null {
  const paneId = paneHolding(slot, key);
  if (paneId === null || paneId === anchorId || !slot.band.includes(anchorId) || !slot.band.includes(paneId)) {
    return null;
  }
  return { ...withBand(slot, placedAfter(bandState(slot), anchorId, paneId)), focusedId: paneId };
}

/** Reorders `key` within the strip of `paneId` (a docked editor's). */
export function reorderTab(slot: ViewSlot, paneId: string, key: string, toIndex: number): ViewSlot {
  const pane = slot.panes[paneId];
  return pane === undefined ? slot : withPane(slot, { ...pane, tabs: moveWithinArray(pane.tabs, key, toIndex) });
}

/** The entry at `from` goes to `to`; the active one stays active. */
export function moveEntry(slot: ViewSlot, from: number, to: number): ViewSlot {
  return withBand(slot, moveInBand(bandState(slot), from, to));
}

/** `keys` lead the band in their order; the middle of them is active, with the caret. */
export function leadWith(slot: ViewSlot, keys: readonly string[]): ViewSlot {
  const lead = keys.map((key) => slot.band.find((id) => slot.panes[id]?.tabs.includes(key)));
  const next = withBand(slot, ledBand(bandState(slot), lead.filter((id): id is string => id !== undefined)));
  return { ...next, focusedId: next.active };
}

/** Closes `key` in `paneId` only; an entry left empty leaves the band (the band's last one stays, empty). */
export function closeTabIn(slot: ViewSlot, paneId: string, key: string): ViewSlot {
  const pane = slot.panes[paneId];
  if (!pane?.tabs.includes(key)) {
    return slot;
  }
  const at = pane.tabs.indexOf(key);
  const tabs = pane.tabs.filter((tab) => tab !== key);
  const active = pane.active === key ? (tabs[at] ?? tabs[at - 1] ?? null) : pane.active;
  const next = withPane(slot, { ...pane, tabs, active });
  return tabs.length === 0 ? collapse(next, paneId) : next;
}

/**
 * Removes `paneId` once its last tab is gone: a docked pane takes its band with it; a band entry leaves the band -- the
 * active one hands over to its right neighbour, at the end to its left (`leaveBand`) -- and the band's last entry stays,
 * empty. A caret that was there goes to the active entry.
 */
function collapse(slot: ViewSlot, paneId: string): ViewSlot {
  const side = dockSideOf(slot.dockPanes, paneId);
  if (side === null && slot.band.length <= 1) {
    return slot;
  }
  const left = side === null ? withBand(slot, leaveBand(bandState(slot), paneId)) : { ...slot, dockPanes: { ...slot.dockPanes, [side]: null } };
  return caretHome(withoutPane(left, paneId), paneId);
}

/** The caret of a pane that is gone from its place stands on the active entry. */
function caretHome(slot: ViewSlot, leftPane: string): ViewSlot {
  return slot.focusedId === leftPane ? { ...slot, focusedId: slot.active } : slot;
}

/** `paneId` leaves the band, its record stays (it goes to a dock); the band's last entry is replaced by an empty pane. */
export function liftOffBand(slot: ViewSlot, paneId: string, mint: Mint): ViewSlot {
  if (slot.band.length > 1) {
    return caretHome(withBand(slot, leaveBand(bandState(slot), paneId)), paneId);
  }
  const empty = mint();
  return caretHome({ ...withPane(slot, lonePane(empty, null)), band: [empty], active: empty }, paneId);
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
    return { ...withPane(without, lonePane(toPaneId, key)), active: toPaneId, focusedId: toPaneId };
  }
  return enterNew(without, toPaneId, key, mint);
}
