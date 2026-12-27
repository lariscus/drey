/**
 * A page of a drawing as plain shapes, for the view of a change (ADR-0124): boxes, arrows and their names where they
 * stand, without colours and fonts. Everything in it is a number, a known word or plain text.
 */
import { arrowName, arrowPoints, boxOf, parentsOf, type Box, type Cell, type Page, type Point } from './drawing-cells';
import { wrapped } from './wrapped-label';

/** What a change did to a part: nothing, it came, it is another one now, or it went. */
export type PartState = 'same' | 'added' | 'changed' | 'removed';

export interface ViewBox extends Box {
  readonly id: string;
  readonly shape: 'box' | 'round' | 'rhombus' | 'ellipse' | 'text';
  readonly lines: readonly ViewLine[];
  readonly font: number;
  readonly state: PartState;
}

export interface ViewLine extends Point {
  readonly text: string;
}

export interface ViewArrow {
  readonly id: string;
  /** `x,y x,y …` of its line. */
  readonly points: string;
  readonly startsWithHead: boolean;
  readonly endsWithHead: boolean;
  readonly label: { readonly text: string; readonly x: number; readonly y: number; readonly w: number; readonly font: number } | null;
  readonly state: PartState;
}

export interface DrawingView {
  readonly boxes: readonly ViewBox[];
  readonly arrows: readonly ViewArrow[];
  readonly viewBox: string;
}

const MARGIN = 10;
const LINE = 1.25;
/** Of its font size, a letter is about so wide. */
export const LETTER = 0.55;

const centre = (box: Box): Point => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 });
const fontOf = (cell: Cell, otherwise: number): number => {
  const size = Number.parseFloat(cell.style.get('fontSize') ?? '');
  return size > 0 && size < 200 ? size : otherwise;
};

function shapeOf(cell: Cell): ViewBox['shape'] {
  const named = cell.style.get('shape') ?? '';
  if (cell.style.has('rhombus') || named === 'rhombus') {
    return 'rhombus';
  }
  if (cell.style.has('ellipse') || /ellipse/i.test(named)) {
    return 'ellipse';
  }
  if (cell.style.has('text') || (cell.style.get('strokeColor') === 'none' && cell.style.get('fillColor') === 'none')) {
    return 'text';
  }
  return cell.style.get('rounded') === '1' ? 'round' : 'box';
}

/** Hidden with its layer or its closed frame, or a group, which draw.io shows no frame of. */
function isShown(page: Page, cell: Cell): boolean {
  const hides = (one: Cell): boolean => one.cell.attributes.get('visible')?.value === '0';
  const around = parentsOf(page, cell);
  return !hides(cell) && !around.some((one) => hides(one) || (one.kind === 'box' && one.cell.attributes.get('collapsed')?.value === '1'));
}

function viewBoxOf(page: Page, cell: Cell, state: PartState): ViewBox {
  const box = boxOf(page, cell);
  const font = fontOf(cell, 12);
  const holds = cell.style.has('swimlane') || [...page.cells.values()].some(({ parent, kind }) => parent === cell.id && kind === 'box');
  const lines = wrapped(cell.name, Math.max(1, Math.floor((box.w - 6) / (font * LETTER))));
  const middle = centre(box);
  const top = holds ? box.y + font : middle.y - ((lines.length - 1) * font * LINE) / 2;
  return { ...box, id: cell.id, shape: shapeOf(cell), font, state, lines: lines.map((text, at) => ({ text, x: middle.x, y: top + at * font * LINE })) };
}

/** Where the way from the middle of `box` to `to` leaves its outline. */
function leaves(box: Box, shape: ViewBox['shape'], to: Point): Point {
  const from = centre(box);
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const [w, h] = [box.w / 2 || 1, box.h / 2 || 1];
  const reach = shape === 'rhombus' ? Math.abs(dx) / w + Math.abs(dy) / h : shape === 'ellipse' ? Math.hypot(dx / w, dy / h) : Math.max(Math.abs(dx) / w, Math.abs(dy) / h);
  return reach <= 1 ? from : { x: from.x + dx / reach, y: from.y + dy / reach };
}

/**
 * The place an arrow is tied to, `exitX=1;exitY=0.5`; null: it may leave anywhere. The numbers name a place of the
 * rectangle around the box; draw.io puts it on the outline, unless `exitPerimeter=0` says it is meant as it stands.
 */
function tied({ box, shape }: Shown, arrow: Cell, side: 'exit' | 'entry'): Point | null {
  const [x, y] = [Number.parseFloat(arrow.style.get(`${side}X`) ?? ''), Number.parseFloat(arrow.style.get(`${side}Y`) ?? '')];
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return null;
  }
  const [dx, dy] = [(x - 0.5) * box.w, (y - 0.5) * box.h];
  const stands = arrow.style.get(`${side}Perimeter`) === '0' || (dx === 0 && dy === 0);
  const from = centre(box);
  // Far along the same way, so that a place inside the box comes out at its outline too.
  return stands ? { x: from.x + dx, y: from.y + dy } : leaves(box, shape, { x: from.x + dx * 1e6, y: from.y + dy * 1e6 });
}

interface Shown {
  readonly box: Box;
  readonly shape: ViewBox['shape'];
}

function lineOf(page: Page, arrow: Cell): Point[] | null {
  const { way, start, end } = arrowPoints(page, arrow);
  const at = (id: string): Shown | null => {
    const cell = page.cells.get(id);
    return cell === undefined || cell.kind !== 'box' ? null : { box: boxOf(page, cell), shape: shapeOf(cell) };
  };
  const [from, to] = [at(arrow.source), at(arrow.target)];
  const first = from === null ? start : (tied(from, arrow, 'exit') ?? centre(from.box));
  const last = to === null ? end : (tied(to, arrow, 'entry') ?? centre(to.box));
  if (first === null || last === null) {
    return null;
  }
  const isFree = (box: Shown | null, side: 'exit' | 'entry'): boolean => box !== null && tied(box, arrow, side) === null;
  return [
    isFree(from, 'exit') ? leaves(from!.box, from!.shape, way[0] ?? last) : first,
    ...way,
    isFree(to, 'entry') ? leaves(to!.box, to!.shape, way.at(-1) ?? first) : last,
  ];
}

/** Half way along the line. */
function middleOf(line: readonly Point[]): Point {
  const parts = line.slice(1).map((to, at) => ({ from: line[at]!, to, long: Math.hypot(to.x - line[at]!.x, to.y - line[at]!.y) }));
  let left = parts.reduce((sum, { long }) => sum + long, 0) / 2;
  for (const { from, to, long } of parts) {
    if (left <= long && long > 0) {
      return { x: from.x + ((to.x - from.x) * left) / long, y: from.y + ((to.y - from.y) * left) / long };
    }
    left -= long;
  }
  return line[0]!;
}

function viewArrowOf(page: Page, arrow: Cell, state: PartState): ViewArrow | null {
  const line = lineOf(page, arrow);
  if (line === null) {
    return null;
  }
  const text = arrowName(page, arrow);
  const font = fontOf(page.labels.get(arrow.id) ?? arrow, 11);
  return {
    id: arrow.id,
    points: line.map(({ x, y }) => `${x},${y}`).join(' '),
    startsWithHead: (arrow.style.get('startArrow') ?? 'none') !== 'none',
    endsWithHead: arrow.style.get('endArrow') !== 'none',
    label: text === '' ? null : { text, ...middleOf(line), w: text.length * font * LETTER + 4, font },
    state,
  };
}

/** What makes two arrows look alike, wherever the boxes they join stand. */
const lookOf = (page: Page, cell: Cell): string =>
  JSON.stringify([cell.kind === 'arrow' ? [arrowName(page, cell), cell.source, cell.target, arrowPoints(page, cell)] : [cell.name, boxOf(page, cell)], cell.styleText]);

/** The page as it is, with what the change from `before` did to its parts; what went stands where it stood. Without `before` every part is `same`. */
export function drawingView(page: Page, before: Page = page): DrawingView {
  const shown = (one: Page, kind: Cell['kind']): Cell[] => [...one.cells.values()].filter((cell) => cell.kind === kind && !cell.style.has('group') && isShown(one, cell));
  const stateOf = (cell: Cell): PartState => {
    const old = before.cells.get(cell.id);
    return old === undefined || old.kind !== cell.kind ? 'added' : lookOf(before, old) === lookOf(page, cell) ? 'same' : 'changed';
  };
  const went = (kind: Cell['kind']): Cell[] => shown(before, kind).filter(({ id }) => page.cells.get(id)?.kind !== kind);
  const boxes = [...went('box').map((cell) => viewBoxOf(before, cell, 'removed')), ...shown(page, 'box').map((cell) => viewBoxOf(page, cell, stateOf(cell)))];
  const arrows = [...went('arrow').map((cell) => viewArrowOf(before, cell, 'removed')), ...shown(page, 'arrow').map((cell) => viewArrowOf(page, cell, stateOf(cell)))].filter((arrow) => arrow !== null);
  return { boxes, arrows, viewBox: frameOf(boxes, arrows) };
}

/** How many things a reader sees changed: an arrow at a box that came or went belongs to that box. */
export function changedPlaces(before: Page, page: Page): number {
  const { boxes, arrows } = drawingView(page, before);
  const changed = boxes.filter(({ state }) => state !== 'same');
  const moved = new Set(changed.filter(({ state }) => state !== 'changed').map(({ id }) => id));
  const ends = (id: string): readonly string[] => [page.cells.get(id), before.cells.get(id)].flatMap((cell) => (cell === undefined ? [] : [cell.source, cell.target]));
  return changed.length + arrows.filter(({ id, state }) => state !== 'same' && !ends(id).some((end) => moved.has(end))).length;
}

function frameOf(boxes: readonly ViewBox[], arrows: readonly ViewArrow[]): string {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  const holds = (x: number, y: number): void => {
    [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
  };
  for (const { x, y, w, h } of boxes) {
    holds(x, y);
    holds(x + w, y + h);
  }
  for (const { points } of arrows) {
    points.split(' ').forEach((point) => holds(Number(point.split(',')[0]), Number(point.split(',')[1])));
  }
  return left === Infinity ? '0 0 100 100' : `${left - MARGIN} ${top - MARGIN} ${right - left + 2 * MARGIN} ${bottom - top + 2 * MARGIN}`;
}
