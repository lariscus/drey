import type { Rect } from './curves';
import { columnsIn, titleOf, type Layout } from './lanes';
import { Lines, type Route } from './lines';
import { callerKey, memberKey, targetKey, type Inside } from './inside';
import type { SystemPicture } from './system-picture';

/** Where everything stands in the picture of the system and in that of one component, in pixels. */

const PART = { h: 84, wide: 178, gap: 180, between: 104, top: 8 };
/** Room at the left for the lines that go around a part of the first column. */
const LEFT = 44;

export function layOutSystem({ parts }: Pick<SystemPicture, 'parts'>, room: number, routes: readonly Route[]): Layout {
  const count = Math.max(1, ...parts.map(({ column }) => column + 1));
  const { wide, gap, width } = columnsIn(room - LEFT, count, { widest: PART.wide, gap: PART.gap, inset: LEFT });
  const pitch = PART.h + PART.between;
  const boxes = new Map(parts.map(({ name, column, row }) => [name, { x: LEFT + column * (wide + gap), y: PART.top + row * pitch, w: wide, h: PART.h }] as const));
  const right = LEFT + width;
  const lines = new Lines({ boxes, right, widest: gap, near: pitch, leftFree: true }).draw(routes);
  return { width: right, height: footOf([...boxes.values(), ...lines.map(({ label }) => label)]), lanes: [], titles: [], boxes, lines };
}

const footOf = (all: readonly Rect[]): number => Math.max(0, ...all.map(({ y, h }) => y + h));

/** A member with a sentence of two lines, and one with its name alone. */
const MEMBER = { h: 78, bare: 38, gap: 30, wide: 420 };
const LANE = { pad: 12, head: 40, foot: 26 };
const SIDE = { h: 56, gap: 28, wide: 200 };
const LEAST_WIDTH = 660;
/** So much of a line between the inside and its neighbours is left for its ends. */
const LINE_ENDS = 16;

/** The members in the middle, one above the other; at each side the other components, near the members they belong to. */
export function layOutInside(title: string, { shown, callers, targets, routes }: Inside, room: number): Layout {
  const width = Math.max(LEAST_WIDTH, room);
  const side = Math.min(SIDE.wide, Math.floor(width * 0.2));
  const gap = Math.min(120, Math.floor(width * 0.135));
  const middle = Math.min(MEMBER.wide, width - 2 * (side + gap));
  const x = side + gap;
  const top = LANE.head + 8;
  const boxes = new Map<string, Rect>();
  let foot = top;
  for (const { name, says } of shown) {
    const h = says === '' ? MEMBER.bare : MEMBER.h;
    boxes.set(memberKey(name), { x, y: foot, w: middle, h });
    foot += h + MEMBER.gap;
  }
  const place = (keys: readonly string[], left: number): void => sideColumn(keys, routes, { boxes, left, wide: side, top });
  place(callers.map(callerKey), 0);
  place(targets.map(targetKey), x + middle + gap);
  const lane = { x: x - LANE.pad, y: top - LANE.head, w: middle + 2 * LANE.pad, h: foot - MEMBER.gap - top + LANE.head + LANE.foot };
  const titles = [titleOf(lane, title)];
  const right = x + middle + gap + side;
  const lines = new Lines({ boxes, right, widest: gap - LINE_ENDS, near: 0, titles }).draw(routes);
  return { width: right, height: footOf([lane, ...boxes.values(), ...lines.map(({ label }) => label)]), lanes: [lane], titles, boxes, lines };
}

/** Each box as near to its members as the others leave it room. */
function sideColumn(keys: readonly string[], routes: readonly Route[], { boxes, left, wide, top }: { readonly boxes: Map<string, Rect>; readonly left: number; readonly wide: number; readonly top: number }): void {
  const wanted = keys.map((key) => {
    const others = routes.flatMap(({ from, to }) => (from === key ? [to] : to === key ? [from] : [])).flatMap((other) => boxes.get(other) ?? []);
    return { key, y: others.length === 0 ? top : Math.min(...others.map((other) => other.y + (other.h - SIDE.h) / 2)) };
  });
  let free = 0;
  for (const { key, y } of [...wanted].sort((a, b) => a.y - b.y)) {
    const at = Math.max(y, free);
    boxes.set(key, { x: left, y: at, w: wide, h: SIDE.h });
    free = at + SIDE.h + SIDE.gap;
  }
}
