import { SideColumn, type Row } from './layout-sides';
import { MiddleColumn } from './layout-middle';
import type { Component, Link, Picture, Rest, Side } from './picture';

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface DrawnLink {
  readonly link: Link;
  readonly path: string;
  readonly arrow: string;
  readonly label: Rect;
}

export interface Lane {
  readonly rect: Rect;
  readonly folder: string;
  readonly side: Side | 'middle';
}

/** Where everything of a picture stands, in pixels from its upper left corner. */
export interface Layout {
  readonly width: number;
  readonly height: number;
  readonly lanes: readonly Lane[];
  readonly boxes: ReadonlyMap<string, Rect>;
  readonly links: readonly DrawnLink[];
  readonly rests: readonly { readonly rest: Rest; readonly rect: Rect; readonly inLane: boolean }[];
}

/** What the words on screen need: how high a box and a label are for the width they get. */
export interface Sizes {
  readonly box: (component: Component, width: number) => number;
  readonly label: (link: Link, width: number) => number;
  readonly title: (folder: string, width: number) => number;
}

export const LANE_PAD = 10;
/** The least widths: a box at a side, one in the middle, the labels beside the middle, the curves between both. */
const LEAST = { side: 150, middle: 178, label: 108, curve: 34 };
const MOST = { side: 212, middle: 240, label: 152, curve: 84 };
const PARTS = ['side', 'middle', 'label', 'curve'] as const;

type Widths = Record<(typeof PARTS)[number], number>;

/** The widths for the room there is; below the least ones the picture scrolls. */
function widthsFor(room: number, sides: number): Widths {
  const total = (of: Widths): number => of.middle + 2 * LANE_PAD + sides * (of.side + of.label + of.curve + 2 * LANE_PAD);
  const share = Math.max(0, Math.min(1, (room - total(LEAST)) / (total(MOST) - total(LEAST))));
  const width = (part: (typeof PARTS)[number]): number => Math.floor(LEAST[part] + (MOST[part] - LEAST[part]) * share);
  return { side: width('side'), middle: width('middle'), label: width('label'), curve: width('curve') };
}

/** Three columns: who uses the middle, the middle itself, what it uses. Every line runs in the free room between two of them. */
export function layOut(picture: Picture, room: number, sizes: Sizes): Layout {
  const has = (side: Side): boolean => picture[side].length > 0 || picture.rest.some((one) => one.side === side);
  const [hasLeft, hasRight] = [has('left'), has('right')];
  const widths = widthsFor(room, Number(hasLeft) + Number(hasRight));
  const gutter = widths.label + widths.curve;
  const sideWidth = widths.side + 2 * LANE_PAD;
  const middle = new MiddleColumn(picture, sizes, { x: (hasLeft ? sideWidth + gutter : 0) + LANE_PAD, w: widths.middle });
  const rightX = middle.right + gutter;
  const order = new Map(picture.middle.map(({ id }, at) => [id, at]));
  const sideOf = (side: Side, x: number): SideColumn => new SideColumn(picture, side, sizes, { x: x + LANE_PAD, w: widths.side, label: widths.label, order });
  const sides = [...(hasLeft ? [sideOf('left', 0)] : []), ...(hasRight ? [sideOf('right', rightX)] : [])];
  const height = Math.max(middle.least, ...sides.map((side) => side.height));
  middle.stand(height);
  sides.forEach((side) => side.stand(height));
  const boxes = new Map([...middle.boxes, ...sides.flatMap(({ boxes: own }) => [...own])]);
  return {
    width: hasRight ? rightX + sideWidth : middle.right,
    height,
    lanes: [...middle.lanes, ...sides.flatMap(({ lanes }) => lanes)],
    boxes,
    links: [...middle.links, ...sides.flatMap((side) => side.rows.map((row) => sideLine(row, side.side, middle.boxes, widths.label)))],
    rests: sides.flatMap(({ rests }) => rests),
  };
}

/** From a neighbour through its label into the middle, or the other way round. */
function sideLine({ link, isIn, box, y, hasBoth, label }: Row, side: Side, boxes: ReadonlyMap<string, Rect>, room: number): DrawnLink {
  const partner = boxes.get(isIn ? link.to : link.from)!;
  const outward = side === 'left' ? 1 : -1;
  const near = side === 'left' ? box.x + box.w : box.x;
  const far = side === 'left' ? partner.x : partner.x + partner.w;
  // Lines of one direction meet in one point of the box, so that its arrow stands there once.
  const port = Math.round(partner.y + partner.h * (hasBoth ? (isIn ? 0.32 : 0.68) : 0.5));
  const bend = near + outward * (LANE_PAD + room);
  const half = (far - bend) / 2;
  const curve = isIn ? `M${near} ${y} H${bend} C${bend + half} ${y} ${far - half} ${port} ${far} ${port}` : `M${far} ${port} C${far - half} ${port} ${bend + half} ${y} ${bend} ${y} H${near}`;
  const tip = isIn ? { x: far, y: port, to: outward } : { x: near, y, to: -outward };
  return { link, path: curve, arrow: `M${tip.x - tip.to * 8} ${tip.y - 5} L${tip.x} ${tip.y} L${tip.x - tip.to * 8} ${tip.y + 5}`, label };
}
