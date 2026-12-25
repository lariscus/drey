import { around, arrowOf, middle, over, pathOf, runsThrough, straight, type Curve, type Rect } from './curves';
import { Labels } from './labels';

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
  /** What a planned change does to it; it moves nothing. */
  readonly mark?: 'new' | 'changes' | 'goes';
}

export interface DrawnLine {
  readonly route: Route;
  readonly curve: Curve;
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
  /** There is room at the left of the first column: a line past a box goes around there. */
  readonly leftFree?: boolean;
  /** What a label should leave free besides the boxes: the titles of the lanes. */
  readonly titles?: readonly Rect[];
}

/** Between two strong lines that leave a box, or reach it, at the same side. */
const APART = 14;
/** So far a line keeps from a title it goes past, and from the corner of a box. */
const PAST = 8;

/** Leads each line from box to box and finds a free place for its label. Pure: same input, same places. */
export class Lines {
  private readonly used = new Map<string, number>();

  constructor(private readonly ground: Ground) {}

  draw(routes: readonly Route[]): readonly DrawnLine[] {
    // A level line between neighbours has the fewest places for its label, so it comes first among its like.
    const level = ({ from, to }: Route): boolean => middle(this.ground.boxes.get(from)) === middle(this.ground.boxes.get(to));
    const sorted = [...routes].sort((a, b) => Number(b.strong) - Number(a.strong) || Number(level(b)) - Number(level(a)));
    const led = sorted.flatMap((route) => {
      const from = this.ground.boxes.get(route.from);
      const to = this.ground.boxes.get(route.to);
      return from === undefined || to === undefined ? [] : [{ route, curve: this.lead(from, to, route, routes) }];
    });
    const labels = new Labels(this.ground, led).place();
    return led.map(({ route, curve }, at) => ({ route, curve, path: pathOf(curve), arrow: arrowOf(curve), label: labels[at]! }));
  }

  /** A line that is not strong leaves the middle of a side to the way: each next one a step further off. */
  private shift(box: Rect, side: string): number {
    const key = `${box.x},${box.y},${side}`;
    const nth = this.used.get(key) ?? 0;
    this.used.set(key, nth + 1);
    return (nth % 2 === 0 ? 1 : -1) * (12 + 8 * Math.floor(nth / 2));
  }

  private lead(from: Rect, to: Rect, route: Route, routes: readonly Route[]): Curve {
    const back = routes.some((other) => other.from === route.to && other.to === route.from);
    // 1 and -1 for two lines that go to and fro between the same boxes.
    const twin = back ? (from.x < to.x || from.y < to.y ? 1 : -1) : 0;
    const right = to.x > from.x;
    if (from.x === to.x) {
      return this.inColumn(from, to, route.strong, twin);
    }
    const fromX = right ? from.x + from.w : from.x;
    const toX = right ? to.x : to.x + to.w;
    if (from.y === to.y && this.isBarred(from, to)) {
      return over(from, to);
    }
    if (from.y === to.y) {
      const y = middle(from) + (route.strong ? 0 : this.shift(to, right ? 'left' : 'right')) + twin * Math.min(22, from.h * 0.25);
      return straight({ x: fromX, y }, { x: toX, y });
    }
    const down = to.y > from.y;
    if (Math.abs(to.y - from.y) <= this.ground.near) {
      const inset = right ? -24 : 24;
      return straight({ x: fromX + inset, y: down ? from.y + from.h : from.y }, { x: toX - inset * 0.66, y: down ? to.y : to.y + to.h });
    }
    const start = { x: fromX, y: middle(from) + (route.strong ? this.fan(from, to, route, routes) : this.shift(from, right ? 'right' : 'left')) };
    const end = { x: toX, y: middle(to) + (route.strong ? 0 : this.shift(to, right ? 'left' : 'right')) };
    const bend = fromX + (toX - fromX) * 0.5;
    return [start, { x: bend, y: start.y }, { x: bend, y: end.y }, end];
  }

  private inColumn(from: Rect, to: Rect, strong: boolean, twin: number): Curve {
    const down = to.y > from.y;
    if (Math.abs(to.y - from.y) > this.ground.near && this.boxBetween(from, to)) {
      const isFirst = this.ground.leftFree === true && from.x === Math.min(...[...this.ground.boxes.values()].map((box) => box.x));
      return around(from, to, isFirst ? -1 : 1);
    }
    const x = from.x + from.w / 2 + (strong ? 0 : this.shift(to, down ? 'top' : 'bottom') * 3) + twin * 34;
    const at = (place: number): Curve => straight({ x: place, y: down ? from.y + from.h : from.y }, { x: place, y: down ? to.y : to.y + to.h });
    const title = (this.ground.titles ?? []).find((one) => runsThrough(at(x), one));
    return at(title === undefined ? x : Math.min(title.x + title.w + PAST, from.x + from.w - PAST));
  }

  /** Strong lines that bend away from the same side of a box start one beside the other, in the order of where they go. */
  private fan(from: Rect, to: Rect, { from: name }: Route, routes: readonly Route[]): number {
    const side = Math.sign(to.x - from.x);
    const ends = routes.flatMap((other) => {
      const end = other.strong && other.from === name ? this.ground.boxes.get(other.to) : undefined;
      return end !== undefined && Math.sign(end.x - from.x) === side && (end.y === from.y || Math.abs(end.y - from.y) > this.ground.near) ? [end.y] : [];
    });
    const sorted = [...new Set(ends)].sort((a, b) => a - b);
    const level = sorted.indexOf(from.y);
    // A level line keeps the middle.
    const centre = level >= 0 ? level : (sorted.length - 1) / 2;
    return Math.max(-1, Math.min(1, (sorted.indexOf(to.y) - centre) / 1.5)) * APART;
  }

  /** Another box stands in the row between the two. */
  private isBarred(a: Rect, b: Rect): boolean {
    const [left, right] = a.x < b.x ? [a, b] : [b, a];
    return [...this.ground.boxes.values()].some((box) => box.x > left.x && box.x < right.x && box.y < a.y + a.h && box.y + box.h > a.y);
  }

  private boxBetween(a: Rect, b: Rect): boolean {
    const [top, bottom] = a.y < b.y ? [a, b] : [b, a];
    return [...this.ground.boxes.values()].some((box) => box.x === a.x && box.y > top.y && box.y < bottom.y);
  }
}
