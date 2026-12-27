/** A place for a new box beside another one, where nothing stands yet; no other box moves for it. */
import { boxOf, parentsOf, type Box, type Cell, type Page, type Point } from './drawing-cells';

const GAP = 60;
const AIR = 15;
const RINGS = 12;

const overlap = (a: Box, b: Box): boolean => a.x < b.x + b.w + AIR && b.x < a.x + a.w + AIR && a.y < b.y + b.h + AIR && b.y < a.y + a.h + AIR;
const inside = (a: Box, b: Box): boolean => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;

/** Right, below, left, above, then the same further away. */
function* around(near: Box, size: { readonly w: number; readonly h: number }): Generator<Point> {
  const middle = { x: near.x + (near.w - size.w) / 2, y: near.y + (near.h - size.h) / 2 };
  for (let ring = 0; ring < RINGS; ring++) {
    const [right, down] = [GAP + ring * (size.w + GAP), GAP + ring * (size.h + GAP)];
    yield { x: near.x + near.w + right, y: middle.y };
    yield { x: middle.x, y: near.y + near.h + down };
    yield { x: near.x - right - size.w, y: middle.y };
    yield { x: middle.x, y: near.y - down - size.h };
  }
}

function below(boxes: readonly Box[]): Point {
  return { x: boxes.reduce((least, box) => Math.min(least, box.x), boxes[0]?.x ?? 40), y: boxes.reduce((most, box) => Math.max(most, box.y + box.h + GAP), 40) };
}

export interface Place extends Point {
  /** The cell the box goes into: that of `near` while there is room in it, else the layer. */
  readonly parent: string | null;
}

export function freePlace(page: Page, near: Cell | null, size: { readonly w: number; readonly h: number }): Place {
  const shapes = [...page.cells.values()].filter(({ kind }) => kind === 'box');
  const boxes = shapes.map((cell) => ({ id: cell.id, ...boxOf(page, cell) }));
  if (near === null) {
    return { ...below(boxes), parent: null };
  }
  const own = parentsOf(page, near).filter(({ kind }) => kind === 'box');
  const at = boxOf(page, near);
  const free = (point: Point, but: ReadonlySet<string>): boolean => !boxes.some((box) => !but.has(box.id) && overlap({ ...point, ...size }, box));
  const outer = own[0];
  if (outer !== undefined) {
    const room = boxOf(page, outer);
    const but = new Set(own.map(({ id }) => id));
    for (const point of around(at, size)) {
      if (inside({ ...point, ...size }, room) && free(point, but)) {
        return { ...point, parent: outer.id };
      }
    }
  }
  const from = own.length === 0 ? at : boxOf(page, own.at(-1)!);
  for (const point of around(from, size)) {
    if (free(point, new Set())) {
      return { ...point, parent: null };
    }
  }
  return { ...below(boxes), parent: null };
}
