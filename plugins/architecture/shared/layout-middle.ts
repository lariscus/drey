import type { DrawnLink, Lane, Rect, Sizes } from './layout';
import type { Link, Picture } from './picture';

const PAD = 10;
/** Left free over and under a label for its line and the arrow. */
const LINE_END = 16;
/** Between two boxes without a line. */
const LEAST_GAP = 24;
/** So much of the free height goes into one gap at most. */
const MOST_EXTRA = 72;
/** The way of a line that goes past a box, at the right of the column. */
const TRACK = 14;
const ROUND = 8;

interface Gap {
  /** Lines between the two boxes beside it, down before up. */
  readonly straight: readonly Link[];
  /** Lines from further away that end at the box over it or under it. */
  readonly arriving: readonly { readonly link: Link; readonly down: boolean }[];
  /** Another folder begins below it. */
  readonly title: number;
}

/** What the picture is about, one below the other. A line past a box runs at the right edge and comes in over its label. */
export class MiddleColumn {
  readonly boxes = new Map<string, Rect>();
  readonly lanes: Lane[] = [];
  readonly links: DrawnLink[] = [];
  /** The least height. */
  readonly least: number;
  readonly right: number;
  private readonly gaps: readonly Gap[];
  private readonly tracks: readonly Link[];

  constructor(
    private readonly picture: Picture,
    private readonly sizes: Sizes,
    private readonly place: { readonly x: number; readonly w: number },
  ) {
    const at = new Map(picture.middle.map(({ id }, i) => [id, i]));
    const own = picture.links.flatMap((link) => {
      const [from, to] = [at.get(link.from), at.get(link.to)];
      return from === undefined || to === undefined ? [] : [{ link, from, to }];
    });
    this.tracks = own.filter(({ from, to }) => Math.abs(from - to) > 1).map(({ link }) => link);
    this.gaps = picture.middle.slice(1).map(({ folder }, i) => ({
      straight: own.filter(({ from, to }) => Math.min(from, to) === i && Math.abs(from - to) === 1).sort((a, b) => b.to - a.to).map(({ link }) => link),
      arriving: own.filter(({ from, to }) => (from < i && to === i + 1) || (from > i + 1 && to === i)).map(({ link, from, to }) => ({ link, down: from < to })),
      title: folder === picture.middle[i]!.folder ? 0 : sizes.title(folder, place.w) + PAD,
    }));
    this.right = place.x + place.w + PAD + this.tracks.length * TRACK;
    this.least = this.draw(0, 0);
  }

  stand(height: number): void {
    const extra = this.gaps.length === 0 ? 0 : Math.min(MOST_EXTRA, (height - this.least) / this.gaps.length);
    const used = this.least + extra * this.gaps.length;
    this.draw(Math.floor((height - used) / 2), Math.floor(extra));
  }

  private heightOf(link: Link, width: number): number {
    return this.sizes.label(link, width);
  }

  /** Two lines to and fro stand beside each other. */
  private widthIn({ straight, arriving }: Gap): number {
    return straight.length + arriving.length > 1 ? (this.place.w - 8) / 2 : this.place.w - 24;
  }

  private gapHeight(gap: Gap): number {
    const width = this.widthIn(gap);
    const [first, ...others] = [Math.max(0, ...gap.straight.map((link) => this.heightOf(link, width))), ...gap.arriving.map(({ link }) => this.heightOf(link, width))];
    const rows = gap.straight.length > 1 || gap.arriving.length > 1 ? first! + others.reduce((sum, h) => sum + h + 6, 0) : Math.max(first!, ...others);
    return (rows === 0 ? LEAST_GAP : rows + 2 * LINE_END) + gap.title;
  }

  private draw(top: number, extra: number): number {
    const { x, w } = this.place;
    const { middle } = this.picture;
    [this.lanes, this.links].forEach((list) => (list.length = 0));
    let y = top + this.sizes.title(middle[0]?.folder ?? '', w);
    let laneTop = top;
    middle.forEach((component, i) => {
      const h = this.sizes.box(component, w);
      this.boxes.set(component.id, { x, y, w, h });
      const gap = this.gaps[i];
      if (gap === undefined || gap.title > 0) {
        this.lanes.push({ folder: component.folder, side: 'middle', rect: { x: x - PAD, y: laneTop, w: this.right - x + PAD, h: y + h + PAD - laneTop } });
      }
      y += h + (gap === undefined ? 0 : this.gapHeight(gap) + extra);
      laneTop = gap !== undefined && gap.title > 0 ? y - gap.title + PAD : laneTop;
    });
    this.gaps.forEach((gap, i) => this.drawGap(gap, this.boxes.get(middle[i]!.id)!, this.boxes.get(middle[i + 1]!.id)!));
    return y + PAD - top;
  }

  private drawGap(gap: Gap, over: Rect, under: Rect): void {
    const width = this.widthIn(gap);
    const top = over.y + over.h;
    const bottom = under.y;
    const free = bottom - gap.title - top;
    const count = gap.straight.length + gap.arriving.length;
    // The title of a folder stands at the left, so a line that passes it keeps to the right.
    const single = this.place.x + this.place.w * (gap.title > 0 ? 0.8 : 0.5);
    const slot = (n: number): number => this.place.x + (n % 2 === 0 ? width / 2 : this.place.w - width / 2);
    const used = this.gapHeight(gap) - gap.title - 2 * LINE_END;
    let y = top + (free - used) / 2;
    const inRow = (h: number): number => top + (free - h) / 2;
    gap.straight.forEach((link, n) => {
      const h = this.heightOf(link, width);
      const lineX = count === 1 ? single : slot(n);
      const down = this.boxes.get(link.from) === over;
      const label = { x: Math.min(lineX - width / 2, this.place.x + this.place.w - width), y: count <= 2 ? inRow(h) : y, w: width, h };
      this.links.push(down ? vertical(link, lineX, top, bottom, label) : vertical(link, lineX, bottom, top, label));
    });
    y += Math.max(0, ...gap.straight.map((link) => this.heightOf(link, width))) + (gap.straight.length > 0 ? 6 : 0);
    gap.arriving.forEach(({ link, down }, n) => {
      const h = this.heightOf(link, width);
      const isBeside = count <= 2;
      const lineX = isBeside ? slot(gap.straight.length + n) : slot(1);
      this.links.push(this.past(link, lineX, down ? bottom : top, { x: lineX - width / 2, y: isBeside ? inRow(h) : y, w: width, h }));
      y += isBeside ? 0 : h + 6;
    });
  }

  /** Out at the right of its box, along the edge of the column, and into the row of its label. */
  private past(link: Link, x: number, end: number, label: Rect): DrawnLink {
    const from = this.boxes.get(link.from)!;
    const track = this.place.x + this.place.w + PAD + (this.tracks.indexOf(link) + 0.5) * TRACK - 4;
    const y = label.y + label.h / 2;
    const start = from.y + from.h * 0.2;
    const way = y > start ? 1 : -1;
    const path = `M${from.x + from.w} ${start} H${track - ROUND} Q${track} ${start} ${track} ${start + way * ROUND} V${y - way * ROUND} Q${track} ${y} ${track - ROUND} ${y} H${x} V${end}`;
    return { link, path, arrow: arrowAt(x, end, end > y ? 1 : -1), label };
  }
}

const arrowAt = (x: number, y: number, way: 1 | -1): string => `M${x - 5} ${y - way * 8} L${x} ${y} L${x + 5} ${y - way * 8}`;
const vertical = (link: Link, x: number, from: number, to: number, label: Rect): DrawnLink => ({ link, path: `M${x} ${from} V${to}`, arrow: arrowAt(x, to, to > from ? 1 : -1), label });
