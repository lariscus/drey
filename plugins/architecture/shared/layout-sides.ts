import type { Lane, Layout, Rect, Sizes } from './layout';
import type { Component, Link, Picture, Side } from './picture';

/** One line of a neighbour. */
export interface Row {
  readonly link: Link;
  /** It leads into the middle. */
  readonly isIn: boolean;
  /** Its component of the middle is reached at this side from both directions. */
  readonly hasBoth: boolean;
  readonly box: Rect;
  readonly y: number;
  readonly label: Rect;
}

interface Place {
  readonly x: number;
  readonly w: number;
  /** The room for the labels between the column and the curves. */
  readonly label: number;
  /** Where each component of the middle stands, counted from the top. */
  readonly order: ReadonlyMap<string, number>;
}

const PAD = 10;
const BETWEEN = { boxes: 12, lanes: 12, labels: 4 };
const REST_H = 28;

/** The neighbours at one side, by folder; each line has a row of its own, so no two labels can meet. */
export class SideColumn {
  readonly boxes = new Map<string, Rect>();
  readonly lanes: Lane[] = [];
  readonly rows: Row[] = [];
  readonly rests: Layout['rests'][number][] = [];
  readonly height: number;

  constructor(
    private readonly picture: Picture,
    readonly side: Side,
    private readonly sizes: Sizes,
    private readonly place: Place,
  ) {
    this.height = this.draw(0);
  }

  /** In the middle of the height the whole picture has. */
  stand(height: number): void {
    this.boxes.clear();
    [this.lanes, this.rows, this.rests].forEach((list) => (list.length = 0));
    this.draw(Math.floor((height - this.height) / 2));
  }

  private linksOf(id: string): readonly Link[] {
    const at = ({ from, to }: Link): number => this.place.order.get(from === id ? to : from) ?? 0;
    return this.picture.links.filter(({ from, to }) => from === id || to === id).sort((a, b) => at(a) - at(b));
  }

  /** Near the components it is connected with, which keeps the lines from crossing. */
  private wish({ id }: Component): number {
    const at = this.linksOf(id).map(({ from, to }) => this.place.order.get(from === id ? to : from) ?? 0);
    return at.reduce((sum, one) => sum + one, 0) / Math.max(1, at.length);
  }

  private draw(top: number): number {
    const own = [...this.picture[this.side]].sort((a, b) => this.wish(a) - this.wish(b));
    const folders = [...new Set(own.map(({ folder }) => folder))];
    const mean = (folder: string): number => {
      const wishes = own.filter((one) => one.folder === folder).map((one) => this.wish(one));
      return wishes.reduce((sum, one) => sum + one, 0) / wishes.length;
    };
    let y = top;
    for (const folder of folders.sort((a, b) => mean(a) - mean(b))) {
      y = this.lane(folder, own.filter((one) => one.folder === folder), y) + BETWEEN.lanes;
    }
    return this.others(folders, y) - BETWEEN.lanes - top;
  }

  private lane(folder: string, components: readonly Component[], top: number): number {
    const { x, w } = this.place;
    let y = top + this.sizes.title(folder, w);
    for (const component of components) {
      y = this.row(component, y) + BETWEEN.boxes;
    }
    const rest = this.picture.rest.find((one) => one.side === this.side && one.folder === folder);
    if (rest !== undefined) {
      this.rests.push({ rest, rect: { x, y: y - 4, w, h: REST_H }, inLane: true });
      y += REST_H;
    }
    const bottom = y - BETWEEN.boxes + PAD;
    this.lanes.push({ folder, side: this.side, rect: { x: x - PAD, y: top, w: w + 2 * PAD, h: bottom - top } });
    return bottom;
  }

  private row(component: Component, top: number): number {
    const { x, w, label: room } = this.place;
    const links = this.linksOf(component.id);
    const heights = links.map((link) => this.sizes.label(link, room));
    const labels = heights.reduce((sum, h) => sum + h + BETWEEN.labels, -BETWEEN.labels);
    const own = this.sizes.box(component, w);
    const box = { x, y: top, w, h: Math.max(own, labels) };
    this.boxes.set(component.id, box);
    let y = top + (box.h - labels) / 2;
    links.forEach((link, i) => {
      const h = heights[i]!;
      const isIn = link.from === component.id;
      const partner = isIn ? link.to : link.from;
      const label = { x: this.side === 'left' ? x + w + PAD : x - PAD - room, y, w: room, h };
      this.rows.push({ link, isIn, box, y: Math.round(y + h / 2), label, hasBoth: this.isReachedBothWays(partner) });
      y += h + BETWEEN.labels;
    });
    return top + box.h;
  }

  private isReachedBothWays(partner: string): boolean {
    const own = new Set(this.picture[this.side].map(({ id }) => id));
    return this.picture.links.some(({ from, to }) => from === partner && own.has(to)) && this.picture.links.some(({ from, to }) => to === partner && own.has(from));
  }

  /** Folders none of whose components is drawn. */
  private others(drawn: readonly string[], top: number): number {
    const rests = this.picture.rest.filter(({ side, folder }) => side === this.side && !drawn.includes(folder));
    if (rests.length === 0) {
      return top;
    }
    const { x, w } = this.place;
    let y = top + PAD;
    for (const rest of rests) {
      const h = this.sizes.title(rest.folder, w - 40);
      this.rests.push({ rest, rect: { x, y, w, h }, inLane: false });
      y += h;
    }
    this.lanes.push({ folder: '', side: this.side, rect: { x: x - PAD, y: top, w: w + 2 * PAD, h: y + PAD - top } });
    return y + PAD + BETWEEN.lanes;
  }
}
