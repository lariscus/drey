import type { ResizeSide } from '../../../shared/ipc-api';
import { VIEW_FRAME } from '../../../shared/view-frame';
import { DOCK_DIVIDER_PX, EDITOR_MIN, type SideDock, type SideWidths } from './dock-fit';

/**
 * The fold rule (req-742):
 * how much room the two side docks get once the window is too narrow for the stored widths.
 *
 * Before it both docks gave way in proportion, down to 180 px and below, so the editor kept
 * `EDITOR_MIN`. Now the editor keeps its room and the docks fold, in the order the owner set:
 * the dock on the side he drags stays, the one opposite gives way and folds by itself under
 * 260 px, and when that is not enough either, the dock on the dragged side folds too.
 *
 * The rule is one pure function of the stored widths, the row's width and the dragged side:
 * what it leaves a dock at a width is the same however the window got there. `DockService` keeps
 * what is not a function of that -- which dock the window folded, a dock the owner opened over
 * the rule -- and lays the docks out by it.
 */

/** The lines the drawn side docks `stored` names take at their inner edge, one each. */
function linesOf(stored: SideWidths): number {
  return (stored.left === null ? 0 : 1) + (stored.right === null ? 0 : 1);
}

/**
 * The least width a side dock is worth drawing. The Calendar's month is 220 px at its least
 * (`src/app/calendar/calendar.css`) and a panel has 12 px of padding on either side; below that
 * the window folds a dock instead of squeezing it.
 */
export const SIDE_FOLD_PX = 260;

/**
 * The document area's room: the width it has at the owner's window of 1360 x 860 with both
 * frame docks (`shared/view-frame.ts`). The docks give way so the editor keeps it.
 */
export const EDITOR_ROOM_WIDTH = 634;

/** The row of the owner's window beside its 44 px rail: the frame's two docks, their two lines and the document area's room. */
const OWNER_ROW = VIEW_FRAME.leftW + VIEW_FRAME.rightW + 2 * DOCK_DIVIDER_PX + EDITOR_ROOM_WIDTH;

/**
 * The width the document area keeps while the docks give way: what it has at the owner's window
 * with the view's own docks -- at most the frame's 634, at least its own minimum. A view whose
 * docks he made wider than the frame's has less than 634 there by his doing; the rule then keeps
 * what he left it, and folds no dock at rest for the frame's sake.
 */
function documentRoom(stored: SideWidths): number {
  return Math.min(EDITOR_ROOM_WIDTH, Math.max(EDITOR_MIN.width, OWNER_ROW - linesOf(stored) - (stored.left ?? 0) - (stored.right ?? 0)));
}

/** Gives way first: the dock opposite the dragged edge. With no dragged side -- the fallback -- it is the right one. */
function givesWayFirst(dragged: ResizeSide): SideDock {
  return dragged === 'right' ? 'left' : 'right';
}

/**
 * The two side docks as the rule leaves them in a row `width` px wide: a width each, or `null`
 * where it draws none. A dock `stored` leaves `null` is not the rule's to draw (folded by hand,
 * or holding no panel) and stays `null`.
 *
 * With the frame's widths beside the 44 px rail: narrowed from the left, the right dock gives
 * way from a window of 1360 px and folds under 1260, the left dock folds under 999; narrowed
 * from the right, the left dock folds under 1300 and the right under 1039.
 */
export function planSideWidths(stored: SideWidths, width: number, dragged: ResizeSide): SideWidths {
  const gives = givesWayFirst(dragged);
  const keeps: SideDock = gives === 'left' ? 'right' : 'left';
  const room = documentRoom(stored);
  const givesWidth = stored[gives];
  const keepsWidth = stored[keeps];

  // The dock opposite gives way so the editor keeps its room, and folds by itself under the
  // least width worth drawing -- or under its own width, where he made it narrower than that.
  let givesDrawn: number | null = null;
  if (givesWidth !== null) {
    const spare = width - linesOf(stored) - room - (keepsWidth ?? 0);
    if (spare >= Math.min(SIDE_FOLD_PX, givesWidth)) {
      givesDrawn = Math.min(givesWidth, spare);
    }
  }
  // The dock on the dragged side keeps its width and does not shrink; it folds when the editor
  // would lose its room with it.
  let keepsDrawn: number | null = null;
  if (keepsWidth !== null && width - DOCK_DIVIDER_PX - keepsWidth >= room) {
    keepsDrawn = keepsWidth;
  }
  return gives === 'left' ? { left: givesDrawn, right: keepsDrawn } : { left: keepsDrawn, right: givesDrawn };
}
