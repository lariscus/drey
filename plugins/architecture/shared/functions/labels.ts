import { middle, overlap, pointAt, runsThrough, type Curve, type Point, type Rect } from './curves';
import type { Ground, Route } from './lines';

interface Led {
  readonly route: Route;
  readonly curve: Curve;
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
/** What it costs to lie on something: nothing else weighs as much, however far the label has to move for it. */
const ON = { box: 10_000, label: 3_000, title: 2_000 };
/** What it costs to hide the line of another connection. */
const OVER_LINE = 25;
/** Each label may move again when it sees where the later ones stand. */
const ROUNDS = 4;
/** The narrowest a label becomes when it finds no free place; its whole name stands in the panel. */
const NARROWEST = 72;

/** A label with the room its number takes. */
export const withNumber = (rect: Rect, isNumbered: boolean): Rect => (isNumbered ? { x: rect.x - NUMBER.left, y: rect.y - NUMBER.over, w: rect.w + NUMBER.left, h: rect.h + NUMBER.over } : rect);

/** Two slanted lines between the same rows cross in the middle, so their labels keep to the ends they come from. */
const isSlanted = ([a, b, , d]: Curve): boolean => a.x !== d.x && a.y !== b.y;

interface Placed {
  readonly rect: Rect;
  readonly cost: number;
}

const least = (all: readonly Placed[]): Placed => all.reduce((best, one) => (one.cost < best.cost ? one : best));

/** Finds a place for every label: on its line or right beside it, and never on a box while there is any other. */
export class Labels {
  private readonly placed: (Rect | null)[];

  constructor(
    private readonly ground: Ground,
    private readonly led: readonly Led[],
  ) {
    this.placed = led.map(() => null);
  }

  place(): readonly Rect[] {
    this.led.forEach((_, at) => (this.placed[at] = this.best(at).rect));
    for (let round = 0; round < ROUNDS; round += 1) {
      const isStill = this.led.every((_, at) => !this.moves(at));
      if (isStill) {
        break;
      }
    }
    return this.placed.map((rect) => rect!);
  }

  /** Only a label that lies on something looks for another place: one that can be read keeps its own. */
  private moves(at: number): boolean {
    const now = this.placed[at]!;
    const cost = this.costOf(now, at);
    if (now.w === 0 || cost < ON.title) {
      return false;
    }
    const next = this.best(at);
    this.placed[at] = next.cost < cost ? next.rect : now;
    return next.cost < cost;
  }

  private best(at: number): Placed {
    const { route } = this.led[at]!;
    if (route.text === '') {
      const { x, y } = pointAt(this.led[at]!.curve, 0.5);
      return { rect: { x, y, w: 0, h: 0 }, cost: 0 };
    }
    const h = route.second ? 38 : 24;
    const wide = Math.min(this.ground.widest, Math.max(route.second ? 72 : 40, Math.round(route.text.length * CHAR) + 16));
    const whole = least(this.placesFor(at, wide, h));
    const narrower = whole.cost < ON.title || wide <= NARROWEST ? [] : [0.85, 0.7, 0.55].map((part) => Math.max(NARROWEST, Math.round(wide * part))).flatMap((w) => this.placesFor(at, w, h).map(({ rect, cost }) => ({ rect, cost: cost + wide - w })));
    return least([whole, ...narrower]);
  }

  private placesFor(at: number, w: number, h: number): readonly Placed[] {
    const { route, curve } = this.led[at]!;
    const [start, , , end] = curve;
    const priced = (rect: Rect, far: number): Placed => ({ rect, cost: this.costOf(rect, at) + far });
    // On a short level line it would hide the arrow: there it stands between the rows, if there is room.
    const isShort = start.y === end.y && w > Math.abs(end.x - start.x) - ENDS;
    const beside = isShort ? this.beside(start, end, w, h).map((rect, nth) => priced(rect, nth * 4)) : [];
    const free = beside.find(({ cost }) => cost < ON.title);
    if (free !== undefined) {
      return [free];
    }
    const rather = isSlanted(curve) ? (route.strong ? 0.3 : 0.74) : 0.5;
    const on: Placed[] = [];
    for (let t = 0.14; t <= 0.861; t += 0.02) {
      const { x, y } = pointAt(curve, t);
      for (const aside of [0, 0.2, -0.2, 0.35, -0.35, 0.48, -0.48]) {
        const left = Math.round(Math.max(0, Math.min(x - w / 2 + aside * w, this.ground.right - w)));
        on.push(priced({ x: left, y: Math.round(y - h / 2), w, h }, Math.abs(t - rather) * 20 + Math.abs(aside) * 30));
      }
    }
    return [...beside, ...on];
  }

  /** Over the two boxes of a level line, under them, and under what stands under them; the lower one of two lines begins under them. */
  private beside(start: Point, end: Point, w: number, h: number): readonly Rect[] {
    const box = [...this.ground.boxes.values()].find(({ x, y, w: wide, h: high }) => (x === start.x || x + wide === start.x) && y < start.y && y + high > start.y);
    if (box === undefined) {
      return [];
    }
    const x = Math.round((start.x + end.x - w) / 2);
    const under = box.y + box.h + BESIDE;
    const lower = under + NUMBER.over;
    const over = box.y - BESIDE - h;
    return (start.y > middle(box) ? [under, lower, under + BESIDE + h, over] : [over, under, lower, under + BESIDE + h]).filter((y) => y >= 0).map((y) => ({ x, y, w, h }));
  }

  private costOf(rect: Rect, at: number): number {
    const own = withNumber(rect, this.led[at]!.route.numbered === true);
    const on = (others: readonly Rect[], margin: number, price: number): number =>
      others.reduce((sum, other) => {
        const area = overlap(own, other, margin);
        return sum + (area === 0 ? 0 : price + area * 2);
      }, 0);
    const labels = this.placed.flatMap((other, nth) => (other === null || nth === at || other.w === 0 ? [] : [withNumber(other, this.led[nth]!.route.numbered === true)]));
    const hides = this.led.filter(({ curve }, nth) => nth !== at && runsThrough(curve, rect, 1)).length;
    return on([...this.ground.boxes.values()], FREE.box, ON.box) + on(this.ground.titles ?? [], FREE.box, ON.title) + on(labels, FREE.label, ON.label) + hides * OVER_LINE;
  }
}
