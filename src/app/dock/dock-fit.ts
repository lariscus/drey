/**
 * How much room the docks get (req-362). A dock has no upper limit of its
 * own: the only thing that stops it is the editor area, which always keeps
 * `EDITOR_MIN`. The stored sizes are what the user dragged; what is drawn
 * is the stored size fitted into the window, so a smaller window makes the
 * docks give way without losing what was stored.
 */

/**
 * The editor area's guaranteed size, in px. 360 wide is one readable column
 * (about 45 characters at the editor's text size) with its tab strip still
 * usable; 200 high is the tab strip and meta bar over five or six lines.
 */
export const EDITOR_MIN = { width: 360, height: 200 } as const;

/** The 1px seam a shown dock draws against the editor area. */
export const DOCK_DIVIDER_PX = 1;

/**
 * A dock's own least size (`dock-clamp.ts`): a drag stops here, and a stored or
 * a declared size is held here. A dock has no upper limit of its own -- the editor's minimum is the limit.
 */
export const SIDE_MIN_PX = 180;
export const BOTTOM_MIN_PX = 100;

/** The two column docks -- the ones that can be folded away as a whole, by hand or by the window. */
export type SideDock = 'left' | 'right';

/** The two side docks, in the order of the layout. */
export const SIDE_DOCKS: readonly SideDock[] = ['left', 'right'];

/** The size of the row the docks and the editor area share. */
export interface DockLayoutSize {
  readonly width: number;
  readonly height: number;
}

/** A side dock's width, or `null` when that dock is not drawn. */
export interface SideWidths {
  readonly left: number | null;
  readonly right: number | null;
}

/** The width both side docks may take together once the editor has its minimum. */
export function sideRoom(layoutWidth: number, shownDocks: number): number {
  return Math.max(0, layoutWidth - EDITOR_MIN.width - shownDocks * DOCK_DIVIDER_PX);
}

/** The height the bottom dock may take once the editor has its minimum. */
export function bottomRoom(layoutHeight: number): number {
  return Math.max(0, layoutHeight - EDITOR_MIN.height - DOCK_DIVIDER_PX);
}

/**
 * Fits the stored side widths into `room`. Fitting first takes from what
 * each dock has above `dockMin`, in proportion; only when both are down to
 * their minimum and the editor still lacks room do they shrink further,
 * again in proportion. A dock that is not drawn stays `null`.
 */
export function fitSideWidths(stored: SideWidths, room: number, dockMin: number): SideWidths {
  const left = stored.left ?? 0;
  const right = stored.right ?? 0;
  const over = left + right - room;
  if (over <= 0) {
    return stored;
  }
  const spare = { left: Math.max(0, left - dockMin), right: Math.max(0, right - dockMin) };
  const spareSum = spare.left + spare.right;
  let fitted: { left: number; right: number };
  if (over <= spareSum) {
    fitted = {
      left: left - (spare.left * over) / spareSum,
      right: right - (spare.right * over) / spareSum,
    };
  } else {
    const floor = { left: left - spare.left, right: right - spare.right };
    const scale = room / (floor.left + floor.right);
    fitted = { left: floor.left * scale, right: floor.right * scale };
  }
  return {
    left: stored.left === null ? null : Math.floor(fitted.left),
    right: stored.right === null ? null : Math.floor(fitted.right),
  };
}

/** Fits the stored bottom height into `room`: the editor's minimum wins. */
export function fitBottomHeight(stored: number, room: number): number {
  return Math.min(stored, room);
}

/**
 * A panel of the bottom dock's row keeps this width at least (req-744): the same least as a
 * side dock's usable width. The row does not squeeze below it -- it shows fewer panels instead.
 */
export const BOTTOM_PANEL_MIN_PX = 260;

/**
 * How many panels the bottom dock's row shows side by side in a dock `width` px wide: each at its least
 * width with a 1px seam between two. At least one; unlimited while the width is not measured.
 */
export function rowCapacity(width: number | null): number {
  if (width === null) {
    return Number.POSITIVE_INFINITY;
  }
  return Math.max(1, Math.floor((width + DOCK_DIVIDER_PX) / (BOTTOM_PANEL_MIN_PX + DOCK_DIVIDER_PX)));
}

/** The open panels the row shows, in their order: those past its capacity close to their icons, the rightmost first. */
export function shownInRow<T>(open: readonly T[], capacity: number): readonly T[] {
  return open.length <= capacity ? open : open.slice(0, capacity);
}

/**
 * The panels to close so that `keep`, just opened, fits: while more are open than the row holds, the open
 * panel farthest to the right -- never `keep` itself -- closes to its icon (req-744).
 */
export function closedForRoom<T>(open: readonly T[], keep: T, capacity: number): readonly T[] {
  const others = open.filter((id) => id !== keep);
  const over = open.length - Math.max(1, capacity);
  return over <= 0 ? [] : others.slice(-over);
}
