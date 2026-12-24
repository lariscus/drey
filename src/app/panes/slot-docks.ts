import { BAND_HEIGHT, DOCK_SIDES, type PaneDockSide } from './pane-snapshot';
import { joinedAreas } from './pane-areas';
import { caretIn, emptyEntry, enterBand, liftOffBand, lonePane, pullTo, withArea, withPane, withoutPane, type Mint } from './slot-edits';
import { areaOfPane, currentArea, dockSideOf, type ViewSlot } from './view-slot';

/** The editors in the docks: a pane that leaves the band for a dock, and the way back. Pure, like `slot-edits.ts`. */

const withoutDocked = (slot: ViewSlot, side: PaneDockSide): ViewSlot => ({ ...slot, dockPanes: { ...slot.dockPanes, [side]: null } });

/**
 * Moves `paneId` into `side`'s editor band. An occupant of that dock comes back to the band first -- a dock hosts one
 * editor, and no drag ever loses a pane. The moved pane ends with the caret.
 */
export function detachPane(slot: ViewSlot, paneId: string, side: PaneDockSide, mint: Mint): ViewSlot {
  const from = dockSideOf(slot.dockPanes, paneId);
  if (from === side || (from === null && areaOfPane(slot, paneId) === undefined)) {
    return slot;
  }
  const occupant = slot.dockPanes[side];
  const free = occupant === null ? slot : reattachPane(slot, occupant, mint);
  const lifted = from === null ? liftOffBand(free, paneId, mint) : withoutDocked(free, from);
  return { ...lifted, dockPanes: { ...lifted.dockPanes, [side]: paneId }, focusedId: paneId };
}

/**
 * Moves a docked pane back to the band: it enters as a new document does -- right after the active entry, active, with
 * the caret -- or takes the place of the band's lone empty pane. Each of its tabs becomes an entry of its own, the
 * pane's active one first.
 */
export function reattachPane(slot: ViewSlot, paneId: string, mint: Mint): ViewSlot {
  const side = dockSideOf(slot.dockPanes, paneId);
  const pane = slot.panes[paneId];
  if (side === null || pane === undefined) {
    return slot;
  }
  const first = pane.active ?? pane.tabs[0] ?? null;
  let next = withPane(withoutDocked(slot, side), lonePane(paneId, first));
  const empty = emptyEntry(next, null);
  const area = currentArea(next);
  next = empty === null ? enterBand(next, area.active, paneId) : withoutPane(withArea(next, { ...area, band: [paneId], active: paneId }), empty);
  let after = paneId;
  for (const tab of pane.tabs.filter((key) => key !== first)) {
    const id = mint();
    next = enterBand(withPane(next, lonePane(id, tab)), after, id);
    after = id;
  }
  return caretIn(pullTo(next, paneId), paneId);
}

/**
 * The editor half of *Reset layout*: every docked pane back on a band, the areas joined into one row, the band heights
 * and the columns' widths reset, the caret on the active entry.
 */
export function resetSlot(slot: ViewSlot, mint: Mint): ViewSlot {
  const home = DOCK_SIDES.reduce((next, side) => {
    const docked = next.dockPanes[side];
    return docked === null ? next : reattachPane(next, docked, mint);
  }, slot);
  const area = joinedAreas(home.areas, currentArea(home));
  const bandHeights = { left: BAND_HEIGHT.default, right: BAND_HEIGHT.default, bottom: BAND_HEIGHT.default };
  return { ...home, areas: [area], used: [area.id], bandHeights, focusedId: area.active };
}
