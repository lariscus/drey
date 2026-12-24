import { BOTTOM_MIN_PX, BOTTOM_PANEL_MIN_PX, DOCK_DIVIDER_PX, EDITOR_MIN, SIDE_MIN_PX } from './dock-fit';
import { EDITOR_ROOM_WIDTH, SIDE_FOLD_PX } from './dock-fold';

/**
 * The clamp table (req-743):
 * one place, for every window size, for every region of a view -- the frame's own views,
 * a preset's and a description's alike. Each number is defined once, beside the rule that
 * draws by it (`dock-fit.ts`, `dock-fold.ts`, req-362 and req-742); this object is where
 * they stand together.
 *
 * A size goes through the table three times:
 * - **declared** -- what a description names. The validator (`views/view-layout.validator.ts`)
 *   refuses a region with no size and one under its least; nothing else is refused for a size,
 *   since the table declares no upper limit.
 * - **stored** -- what the owner's layout keeps. `DockService` holds it at the least.
 * - **drawn** -- what the window gives. Between the least and what leaves the editor its room,
 *   by the fold rule for a side dock and by the height's fit for the bottom dock.
 */
export const CLAMP_TABLE = {
  /** A side dock: declared a width in px; gives way and folds by itself by the fold rule, under `fold`. */
  side: { min: SIDE_MIN_PX, fold: SIDE_FOLD_PX },
  /**
   * The bottom dock: declared a height in px; gives way in height, as `fitBottomHeight` does; never folds. Its panels lie
   * side by side, each at least `panelMin` wide: the row shows fewer panels rather than squeeze them (req-744).
   */
  bottom: { min: BOTTOM_MIN_PX, panelMin: BOTTOM_PANEL_MIN_PX },
  /** The document area: the rest. It keeps `roomWidth` while the docks give way, and never less than `min`. */
  document: { min: EDITOR_MIN, roomWidth: EDITOR_ROOM_WIDTH },
  /** The top strip: nothing to declare, a fixed 40 px -- the height of the dock strips and the tab row. Declared, drawn by no build yet. */
  topStrip: { height: 40 },
  /** The line a shown dock draws against the editor area. */
  divider: DOCK_DIVIDER_PX,
} as const;
