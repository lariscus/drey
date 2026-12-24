/** One thread of the lane as placement sees it: where its line stands, how tall it is, how much air it wants around it. */
export interface LaneItem {
  readonly id: string;
  /** Where the thread's line stands, from the top of the lane (never negative: a detached thread stands at 0). */
  readonly top: number;
  readonly height: number;
  /** The room this item keeps to a neighbour; two neighbours keep the larger of the two. */
  readonly margin: number;
}

/** A card that stands at a fixed place: the open one at its own line, the one under the pointer where it stood. */
export interface LaneAnchor {
  readonly id: string;
  readonly y: number;
}

function gap(a: LaneItem, b: LaneItem): number {
  return Math.max(a.margin, b.margin);
}

function overlaps(items: readonly LaneItem[], y: readonly number[]): boolean {
  return items.some((item, i) => i + 1 < items.length && (y[i] ?? 0) + item.height > (y[i + 1] ?? 0) + 0.001);
}

/**
 * Downwards every item stands at its line or under the one before (`y = max(top, floor)`); then, upwards from the end,
 * a movable item that would run into the one after it is lifted just far enough (`y = min(y, next - gap - h)`).
 * Without an anchor the second pass changes nothing: a plain push-down.
 */
function solve(items: readonly LaneItem[], anchors: ReadonlyMap<string, number>): number[] {
  const y: number[] = [];
  let floor = Number.NEGATIVE_INFINITY;
  items.forEach((item, i) => {
    const at = anchors.get(item.id) ?? Math.max(item.top, floor);
    y.push(at);
    const next = items[i + 1];
    floor = at + item.height + (next === undefined ? 0 : gap(item, next));
  });
  for (let i = items.length - 2; i >= 0; i--) {
    const item = items[i]!;
    const next = items[i + 1]!;
    if (!anchors.has(item.id)) {
      y[i] = Math.min(y[i]!, y[i + 1]! - item.height - gap(item, next));
    }
  }
  return y;
}

/** The least y each item can have: the items before it packed from the lane's top, so nothing stands above it. */
function packed(items: readonly LaneItem[]): Map<string, number> {
  const out = new Map<string, number>();
  let floor = 0;
  items.forEach((item, i) => {
    out.set(item.id, floor);
    const next = items[i + 1];
    floor += item.height + (next === undefined ? 0 : gap(item, next));
  });
  return out;
}

/**
 * Where each item of the lane stands (owner's draft A, 2026-12-15). `items` are in the order of the text. An anchor
 * keeps its place; the items above it move up only as far as needed and those below it down only as far as needed.
 * Anchors are listed by rank: when they cannot all stand where they want (two open cards on one line), the last is
 * given up until nothing overlaps. Nothing stands above the lane's top: where the rows above an anchor do not fit
 * between the top and its line, the anchor moves down just enough (the order stays, nothing overlaps).
 */
export function placeLane(items: readonly LaneItem[], anchors: readonly LaneAnchor[]): ReadonlyMap<string, number> {
  const known = new Set(items.map((item) => item.id));
  const least = packed(items);
  let kept = anchors.filter((anchor) => known.has(anchor.id)).map((anchor) => ({ id: anchor.id, y: Math.max(anchor.y, least.get(anchor.id) ?? 0) }));
  for (;;) {
    const y = solve(items, new Map(kept.map((anchor) => [anchor.id, anchor.y] as const)));
    if (kept.length <= 1 || !overlaps(items, y)) {
      return new Map(items.map((item, i) => [item.id, y[i] ?? 0] as const));
    }
    kept = kept.slice(0, -1);
  }
}
