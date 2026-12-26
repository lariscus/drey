/** Marks a place a native view fills, such as a web page: it is painted above the whole document, whatever its z-index. */
export const NATIVE_VIEW = '[data-native-view]';

const GAP = 6;
const EDGE = 4;

interface Size {
  readonly width: number;
  readonly height: number;
}

interface Point {
  readonly left: number;
  readonly top: number;
}

type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;

const covered = (at: Point, size: Size, views: readonly Box[]): boolean =>
  views.some((view) => at.left < view.right && at.left + size.width > view.left && at.top < view.bottom && at.top + size.height > view.top);

/** `left` moved off every view that lies wholly beside the anchor. */
function besideViews(left: number, size: Size, anchor: Box, views: readonly Box[]): number {
  return views.reduce(
    (at, view) => (anchor.left >= view.right ? Math.max(at, view.right) : anchor.right <= view.left ? Math.min(at, view.left - size.width) : at),
    left,
  );
}

/**
 * Where the tooltip of `anchor` goes: centred below it, above it when there is no room or a native view would cover it
 * there, else shifted off a view beside the anchor. Where nothing is free it stays below.
 */
export function placeTooltip(anchor: DOMRect, size: Size, window: Size, views: readonly Box[]): Point {
  const inWindow = (left: number): number => Math.max(EDGE, Math.min(left, window.width - size.width - EDGE));
  const left = inWindow(anchor.left + anchor.width / 2 - size.width / 2);
  const shifted = inWindow(besideViews(left, size, anchor, views));
  const below = anchor.bottom + GAP;
  const above = anchor.top - size.height - GAP;
  const places = [{ left, top: below }, { left, top: above }, { left: shifted, top: below }, { left: shifted, top: above }];
  const fits = places.filter(({ top }) => top >= 0 && top + size.height <= window.height);
  return fits.find((at) => !covered(at, size, views)) ?? fits[0] ?? places[1]!;
}
