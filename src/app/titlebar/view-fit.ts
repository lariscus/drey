/** Room one segment takes: its label at the chrome size, padding and the gap. */
export function segmentWidth(label: string): number {
  return Math.min(label.length, 18) * 7.2 + 28;
}

/** The free drag area each side of the views keeps, at least. */
export const DRAG_MIN = 48;

/** The chevron that opens the views menu. */
export const MENU_WIDTH = 30;

/**
 * Which views get a segment of their own (req-434): all of them while they fit
 * in `available` px beside the chevron; otherwise as many as fit, the active view
 * always among them (the chevron's menu lists them all). Returns the indices in
 * order.
 */
export function fitViews(labels: readonly string[], activeIndex: number, available: number): number[] {
  const widths = labels.map(segmentWidth);
  const all = labels.map((_, i) => i);
  if (widths.reduce((a, b) => a + b, 0) + MENU_WIDTH <= available) {
    return all;
  }
  const room = available - MENU_WIDTH;
  const taken: number[] = [];
  let used = 0;
  for (const i of all) {
    if (used + widths[i] > room) {
      break;
    }
    taken.push(i);
    used += widths[i];
  }
  if (activeIndex >= 0 && !taken.includes(activeIndex)) {
    while (taken.length > 0 && used + widths[activeIndex] > room) {
      used -= widths[taken.pop() as number];
    }
    taken.push(activeIndex);
    taken.sort((a, b) => a - b);
  }
  return taken;
}
