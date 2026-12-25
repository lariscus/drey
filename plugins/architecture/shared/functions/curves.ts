/** The geometry under the pictures of functions, in pixels. */
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** The four points of a cubic curve. */
export type Curve = readonly [Point, Point, Point, Point];

export const middle = (box: Rect | undefined): number => (box === undefined ? 0 : box.y + box.h / 2);

export const straight = (a: Point, b: Point): Curve => [a, { x: a.x + (b.x - a.x) / 3, y: a.y + (b.y - a.y) / 3 }, { x: a.x + ((b.x - a.x) * 2) / 3, y: a.y + ((b.y - a.y) * 2) / 3 }, b];

/** Along the right (1) or the left (-1) side of a lane, past the boxes between the two. */
export function around(from: Rect, to: Rect, side: 1 | -1): Curve {
  const x = side === 1 ? from.x + from.w : from.x;
  const out = x + side * (30 + Math.min(24, Math.max(0, Math.abs(to.y - from.y) - 288) / 16));
  return [{ x, y: middle(from) - 12 }, { x: out, y: middle(from) - 12 }, { x: out, y: middle(to) + 12 }, { x, y: middle(to) + 12 }];
}

/** Over the boxes between two in one row. */
export function over(from: Rect, to: Rect): Curve {
  const [start, end] = to.x > from.x ? [from.x + from.w - 40, to.x + 40] : [from.x + 40, to.x + to.w - 40];
  return [{ x: start, y: from.y }, { x: start, y: from.y - 46 }, { x: end, y: to.y - 46 }, { x: end, y: to.y }];
}

export function pointAt([a, b, c, d]: Curve, t: number): Point {
  const s = 1 - t;
  const mix = (key: 'x' | 'y'): number => s * s * s * a[key] + 3 * s * s * t * b[key] + 3 * s * t * t * c[key] + t * t * t * d[key];
  return { x: mix('x'), y: mix('y') };
}

/** The area two rectangles share; `margin` makes them larger. */
export function overlap(a: Rect, b: Rect, margin = 0): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) + margin;
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) + margin;
  return w > 0 && h > 0 ? w * h : 0;
}

const STEPS = Array.from({ length: 49 }, (_, at) => 0.02 + at * 0.02);

/** Whether a curve runs through a rectangle, its rim of `rim` pixels left out. */
export const runsThrough = (curve: Curve, { x, y, w, h }: Rect, rim = 0): boolean =>
  STEPS.some((t) => {
    const point = pointAt(curve, t);
    return point.x > x + rim && point.x < x + w - rim && point.y > y + rim && point.y < y + h - rim;
  });

const at = (point: Point): string => `${point.x.toFixed(1)} ${point.y.toFixed(1)}`;

export const pathOf = ([a, b, c, d]: Curve): string => `M${at(a)} C${at(b)} ${at(c)} ${at(d)}`;

export function arrowOf(curve: Curve): string {
  const end = curve[3];
  const before = pointAt(curve, 0.94);
  const length = Math.hypot(end.x - before.x, end.y - before.y) || 1;
  const u = (end.x - before.x) / length;
  const v = (end.y - before.y) / length;
  const wing = (side: number): Point => ({ x: end.x - u * 8 - v * 4.5 * side, y: end.y - v * 8 + u * 4.5 * side });
  return `M${at(wing(1))} L${at(end)} L${at(wing(-1))}`;
}
