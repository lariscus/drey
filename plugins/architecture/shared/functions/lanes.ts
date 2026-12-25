import type { FunctionPicture } from './function-picture';
import { Lines, type DrawnLine, type Rect, type Route } from './lines';

/** Where everything of the picture of a function stands, in pixels from its upper left corner. */
export interface Layout {
  readonly width: number;
  readonly height: number;
  readonly lanes: readonly Rect[];
  readonly boxes: ReadonlyMap<string, Rect>;
  readonly lines: readonly DrawnLine[];
}

const LANE_PAD = 12;
/** Over the first box of a lane: its title. */
const LANE_HEAD = 40;
const LANE_FOOT = 26;
const FIRST_ROW = 48;
const PITCH = 144;
const BOX_H = 56;
/** Below this width the lanes stay as they are and the picture scrolls. */
const MIN_WIDTH = 660;
const MAX_LANE = 208;
/** The least room between two lanes, a short label with both ends of its line, and the most. */
const GAP = { least: 76, most: 112 };
/** Room at the right for the lines that go around a box of the last lane. */
const RIGHT = 20;
/** How far a label may reach over the boxes at its two sides together. */
const LABEL_OVER = 28;
/** So wide is a character of a title, generously. */
const TITLE_CHAR = 7.6;

/** What stands beside the name of a lane. */
export const folderOf = ({ folder }: FunctionPicture['lanes'][number]): string => folder.replace(/^packages\//, '');

/** A lane's title as a place that labels leave free. */
const titleOf = ({ x, y, w }: Rect, text: string): Rect => ({ x: x + LANE_PAD, y: y + 8, w: Math.min(w - 2 * LANE_PAD, Math.round(text.length * TITLE_CHAR)), h: 24 });

/** Columns of one width over the room there is. */
function columnsIn(room: number, count: number): { readonly wide: number; readonly gap: number } {
  const width = Math.max(MIN_WIDTH, room) - RIGHT;
  const wide = Math.min(MAX_LANE, Math.floor((width - (count - 1) * GAP.least) / count));
  return { wide, gap: count === 1 ? 0 : Math.min(GAP.most, Math.floor((width - count * wide) / (count - 1))) };
}

/** Places the lanes and their boxes, and leads the lines between them. */
export function layOut({ lanes, blocks }: Pick<FunctionPicture, 'lanes' | 'blocks'>, room: number, routes: readonly Route[]): Layout {
  const count = Math.max(1, ...lanes.map(({ column }) => column + 1));
  const { wide, gap } = columnsIn(room, count);
  const boxes = new Map(blocks.map(({ name, lane, row }) => [name, { x: lanes[lane]!.column * (wide + gap) + LANE_PAD, y: FIRST_ROW + row * PITCH, w: wide - 2 * LANE_PAD, h: BOX_H }] as const));
  const grounds = lanes.map(({ column }, i): Rect => {
    const rows = blocks.filter(({ lane }) => lane === i).map(({ row }) => row);
    const top = FIRST_ROW + Math.min(...rows) * PITCH - LANE_HEAD;
    return { x: column * (wide + gap), y: top, w: wide, h: FIRST_ROW + Math.max(...rows) * PITCH + BOX_H + LANE_FOOT - top };
  });
  const width = (count - 1) * (wide + gap) + wide + RIGHT;
  const titles = grounds.map((ground, i) => titleOf(ground, `${lanes[i]!.title} ${folderOf(lanes[i]!)}`));
  const lines = new Lines({ boxes, right: width, widest: gap + 2 * LANE_PAD + LABEL_OVER, near: PITCH, titles }).draw(routes);
  return { width, height: Math.max(...[...grounds, ...lines.map(({ label }) => label)].map(({ y, h }) => y + h)), lanes: grounds, boxes, lines };
}
