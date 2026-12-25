/** Leads lines between boxes and finds places for their labels. Pure: same input, same places. */
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

/** A line to draw, from box to box, and what stands on it. */
export interface Route {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  /** The first line of the label; empty for a line without one. */
  readonly text: string;
  /** Whether the label has a second line, such as IPC. */
  readonly second: boolean;
  /** Drawn first and in the middle of the sides; the others give way to it. */
  readonly strong: boolean;
  /** The number of a step stands out of its label. */
  readonly numbered?: boolean;
  /** How it looks now, where that is not told by `strong`; it moves nothing. */
  readonly tone?: 'lit' | 'way' | 'weak';
}

export interface DrawnLine {
  readonly route: Route;
  readonly path: string;
  readonly arrow: string;
  readonly label: Rect;
}

/** What the lines find: the boxes, how far they and their labels may reach, and how they leave a box. */
export interface Ground {
  readonly boxes: ReadonlyMap<string, Rect>;
  readonly right: number;
  /** The widest a label may be. */
  readonly widest: number;
  /** Up to this distance a line to another column is slanted from edge to edge; beyond it, it leaves at the side. */
  readonly near: number;
  /** What a label should leave free besides the boxes: the titles of the lanes. */
  readonly titles?: readonly Rect[];
}

const CHAR = 7.3;
/** So much of a short line must stay free for its arrow. */
const ENDS = 10;
/** Between a box and a label that stands under or over the gap beside it. */
const BESIDE = 5;
/** So much is left free around a box, and between two labels. */
const FREE = { box: 4, label: 2 };
/** So far the number of a step stands out of its label. */
const NUMBER = { left: 8, over: 13 };

const middle = (box: Rect | undefined): number => (box === undefined ? 0 : box.y + box.h / 2);

const labelSize = ({ text, second }: Route, most: number): { readonly w: number; readonly h: number } =>
  text === '' ? { w: 0, h: 0 } : { w: Math.min(most, Math.max(second ? 72 : 40, Math.round(text.length * CHAR) + 16)), h: second ? 38 : 24 };

type Curve = readonly Point[];

/** Leads each line from box to box and finds a free place for its label. Lines of the way come first, so the others give way. */
export class Lines {
  private readonly labels: Rect[] = [];
  private readonly used = new Map<string, number>();

  constructor(private readonly ground: Ground) {}

  draw(routes: readonly Route[]): readonly DrawnLine[] {
    // A level line between neighbours has the fewest places for its label, so it comes first among its like.
    const level = ({ from, to }: Route): boolean => middle(this.ground.boxes.get(from)) === middle(this.ground.boxes.get(to));
    return [...routes].sort((a, b) => Number(b.strong) - Number(a.strong) || Number(level(b)) - Number(level(a))).flatMap((route) => {
      const from = this.ground.boxes.get(route.from);
      const to = this.ground.boxes.get(route.to);
      if (from === undefined || to === undefined) {
        return [];
      }
      const back = routes.some((other) => other.from === route.to && other.to === route.from);
      const curve = this.lead(from, to, route.strong, back ? (from.x < to.x || from.y < to.y ? 1 : -1) : 0);
      const { w, h } = labelSize(route, this.ground.widest);
      const label = this.place(curve, { w, h, numbered: route.numbered === true }, slanted(curve) ? (route.strong ? 0.3 : 0.74) : 0.5);
      if (w > 0) {
        this.labels.push(withNumber(label, route.numbered === true));
      }
      return [{ route, path: pathOf(curve), arrow: arrowOf(curve), label }];
    });
  }

  /** A line that is not strong leaves the middle of a side to the way: each next one a step further off. */
  private shift(box: Rect, side: string, strong: boolean): number {
    if (strong) {
      return 0;
    }
    const key = `${box.x},${box.y},${side}`;
    const nth = this.used.get(key) ?? 0;
    this.used.set(key, nth + 1);
    return (nth % 2 === 0 ? 1 : -1) * (12 + 8 * Math.floor(nth / 2));
  }

  /** `twin`: 1 and -1 for two lines that go to and fro between the same boxes. */
  private lead(from: Rect, to: Rect, strong: boolean, twin: number): Curve {
    const down = to.y > from.y;
    if (from.x === to.x) {
      const near = Math.abs(to.y - from.y) <= this.ground.near;
      if (near || !this.boxBetween(from, to)) {
        const x = from.x + from.w / 2 + this.shift(to, down ? 'top' : 'bottom', strong) * 3 + twin * 34;
        return straight({ x, y: down ? from.y + from.h : from.y }, { x, y: down ? to.y : to.y + to.h });
      }
      return around(from, to);
    }
    const right = to.x > from.x;
    const fromX = right ? from.x + from.w : from.x;
    const toX = right ? to.x : to.x + to.w;
    if (from.y === to.y) {
      const y = from.y + from.h / 2 + this.shift(to, right ? 'left' : 'right', strong) + twin * Math.min(22, from.h * 0.25);
      return straight({ x: fromX, y }, { x: toX, y });
    }
    if (Math.abs(to.y - from.y) <= this.ground.near) {
      const inset = right ? -24 : 24;
      return straight({ x: fromX + inset, y: down ? from.y + from.h : from.y }, { x: toX - inset * 0.66, y: down ? to.y : to.y + to.h });
    }
    const start = { x: fromX, y: from.y + from.h / 2 + this.shift(from, right ? 'right' : 'left', strong) };
    const end = { x: toX, y: to.y + to.h / 2 + this.shift(to, right ? 'left' : 'right', strong) };
    const bend = fromX + (toX - fromX) * 0.5;
    return [start, { x: bend, y: start.y }, { x: bend, y: end.y }, end];
  }

  private boxBetween(a: Rect, b: Rect): boolean {
    const [top, bottom] = a.y < b.y ? [a, b] : [b, a];
    return [...this.ground.boxes.values()].some((box) => box.x === a.x && box.y > top.y && box.y < bottom.y);
  }

  /** The place on the line that covers the least of boxes and other labels, near `rather`; the line may cross it off its middle. */
  private place(curve: Curve, { w, h, numbered }: { readonly w: number; readonly h: number; readonly numbered: boolean }, rather: number): Rect {
    const [start, , , end] = curve;
    // On a short level line it would hide the arrow: there it stands between the rows, if there is room.
    const short = start!.y === end!.y && w > Math.abs(end!.x - start!.x) - ENDS;
    const beside = short ? this.beside(start!, end!, w, h).map((rect) => ({ rect, cost: this.covered(rect, numbered) })) : [];
    const free = beside.find(({ cost }) => cost === 0);
    if (free !== undefined) {
      return free.rect;
    }
    let best = beside.reduce<{ readonly rect: Rect; readonly cost: number } | null>((least, one) => (least === null || one.cost < least.cost ? one : least), null);
    for (let t = 0.14; t <= 0.861; t += 0.04) {
      const { x, y } = pointAt(curve, t);
      for (const aside of [0, 0.35, -0.35]) {
        const rect = { x: Math.round(Math.max(0, Math.min(x - w / 2 + aside * w, this.ground.right - w))), y: Math.round(y - h / 2), w, h };
        const cost = this.covered(rect, numbered) + Math.abs(t - rather) * 20 + Math.abs(aside) * 30;
        if (best === null || cost < best.cost) {
          best = { rect, cost };
        }
      }
    }
    return best!.rect;
  }

  /** Over the two boxes of a level line, under them, and under what stands under them; the lower one of two lines begins under them. */
  private beside(start: Point, end: Point, w: number, h: number): readonly Rect[] {
    const box = [...this.ground.boxes.values()].find(({ x, y, w: wide, h: high }) => (x === start.x || x + wide === start.x) && y < start.y && y + high > start.y);
    if (box === undefined) {
      return [];
    }
    const x = Math.round((start.x + end.x - w) / 2);
    const under = box.y + box.h + BESIDE;
    const over = box.y - BESIDE - h;
    return (start.y > middle(box) ? [under, under + BESIDE + h, over] : [over, under, under + BESIDE + h]).filter((y) => y >= 0).map((y) => ({ x, y, w, h }));
  }

  private covered(rect: Rect, numbered: boolean): number {
    const boxes = [...this.ground.boxes.values(), ...(this.ground.titles ?? [])].reduce((sum, box) => sum + overlap(rect, box, FREE.box), 0);
    return boxes * 2 + this.labels.reduce((sum, label) => sum + overlap(withNumber(rect, numbered), label, FREE.label), 0);
  }
}

/** A label with the room its number takes. */
const withNumber = (rect: Rect, numbered: boolean): Rect => (numbered ? { x: rect.x - NUMBER.left, y: rect.y - NUMBER.over, w: rect.w + NUMBER.left, h: rect.h + NUMBER.over } : rect);

/** Two slanted lines between the same rows cross in the middle, so their labels keep to the ends they come from. */
const slanted = ([a, b, , d]: Curve): boolean => a!.x !== d!.x && a!.y !== b!.y;

const straight = (a: Point, b: Point): Curve => [a, { x: a.x + (b.x - a.x) / 3, y: a.y + (b.y - a.y) / 3 }, { x: a.x + ((b.x - a.x) * 2) / 3, y: a.y + ((b.y - a.y) * 2) / 3 }, b];

/** Along the right side of a lane, past the boxes between the two. */
function around(from: Rect, to: Rect): Curve {
  const x = from.x + from.w;
  const out = x + (30 + Math.min(24, Math.max(0, Math.abs(to.y - from.y) - 288) / 16));
  return [{ x, y: from.y + from.h / 2 - 12 }, { x: out, y: from.y + from.h / 2 - 12 }, { x: out, y: to.y + to.h / 2 + 12 }, { x, y: to.y + to.h / 2 + 12 }];
}

function pointAt([a, b, c, d]: Curve, t: number): Point {
  const s = 1 - t;
  const mix = (key: 'x' | 'y'): number => s * s * s * a![key] + 3 * s * s * t * b![key] + 3 * s * t * t * c![key] + t * t * t * d![key];
  return { x: mix('x'), y: mix('y') };
}

function overlap(a: Rect, b: Rect, margin: number): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) + margin;
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) + margin;
  return w > 0 && h > 0 ? w * h : 0;
}

const at = (point: Point): string => `${point.x.toFixed(1)} ${point.y.toFixed(1)}`;
const pathOf = ([a, b, c, d]: Curve): string => `M${at(a!)} C${at(b!)} ${at(c!)} ${at(d!)}`;

function arrowOf(curve: Curve): string {
  const end = curve[3]!;
  const before = pointAt(curve, 0.94);
  const length = Math.hypot(end.x - before.x, end.y - before.y) || 1;
  const u = (end.x - before.x) / length;
  const v = (end.y - before.y) / length;
  const wing = (side: number): Point => ({ x: end.x - u * 8 - v * 4.5 * side, y: end.y - v * 8 + u * 4.5 * side });
  return `M${at(wing(1))} L${at(end)} L${at(wing(-1))}`;
}
