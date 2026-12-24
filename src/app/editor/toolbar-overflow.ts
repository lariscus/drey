/**
 * Which formatting-toolbar buttons fit (req-468): no scrolling and no second
 * row -- when the bar is narrow, buttons move into the … menu by priority.
 * C goes first, then B, then A, each from the right end of the bar (D-113):
 * what does not fit is in …, nothing is cut off.
 * A group whose buttons all left takes its separator with it.
 *
 * Pure and measured in fixed widths (the buttons are fixed-size), so the
 * component only feeds it the space a ResizeObserver reports.
 */
export type ToolbarPriority = 'A' | 'B' | 'C';

export interface ToolbarSlot {
  readonly id: string;
  readonly group: number;
  readonly priority: ToolbarPriority;
  readonly width: number;
}

/** The bar's spacing (the strip's CSS): 2 px between buttons, a 1 px separator with 6 px on each side. */
export const TOOLBAR_GAP = 2;
export const TOOLBAR_SEPARATOR = 13;

/** The width the visible slots take, separators included. */
export function stripWidth(slots: readonly ToolbarSlot[]): number {
  let width = 0;
  slots.forEach((slot, i) => {
    if (i > 0) {
      width += slot.group === slots[i - 1].group ? TOOLBAR_GAP : TOOLBAR_GAP * 2 + TOOLBAR_SEPARATOR;
    }
    width += slot.width;
  });
  return width;
}

/** The ids that leave the bar for `available` px, in the bar's order. */
export function overflowingSlots(slots: readonly ToolbarSlot[], available: number): readonly string[] {
  const visible = [...slots];
  const order: ToolbarPriority[] = ['C', 'B', 'A'];
  for (const priority of order) {
    for (let i = visible.length - 1; i >= 0 && stripWidth(visible) > available; i--) {
      if (visible[i].priority === priority) {
        visible.splice(i, 1);
      }
    }
  }
  const kept = new Set(visible.map((slot) => slot.id));
  return slots.filter((slot) => !kept.has(slot.id)).map((slot) => slot.id);
}
