/** What stands on a page of a drawing: its boxes and arrows with their names, ends and places. */
import { labelText } from './label-text';
import { scanXml, type XmlElement } from './xml-scan';

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Box extends Point {
  readonly w: number;
  readonly h: number;
}

export interface Cell {
  readonly id: string;
  /** `label`: the text draw.io keeps as a box of its own on an arrow; `other`: a layer, or a cell without a shape. */
  readonly kind: 'box' | 'arrow' | 'label' | 'other';
  readonly name: string;
  readonly parent: string;
  readonly source: string;
  readonly target: string;
  readonly style: ReadonlyMap<string, string>;
  /** The style as it is written. */
  readonly styleText: string;
  /** The whole cell in the page's text, with the `object` around it that carries its name and id. */
  readonly shell: XmlElement;
  readonly cell: XmlElement;
  readonly geometry: XmlElement | null;
}

export interface Page {
  readonly model: string;
  readonly root: XmlElement;
  readonly cells: ReadonlyMap<string, Cell>;
  /** By an arrow's id: the texts that lie on it as cells of their own. */
  readonly labels: ReadonlyMap<string, readonly Cell[]>;
  /** The ids of all cells a box lies in. */
  readonly holders: ReadonlySet<string>;
}

const number = (element: XmlElement | null, name: string): number => {
  const value = Number.parseFloat(element?.attributes.get(name)?.value ?? '');
  return Number.isFinite(value) && Math.abs(value) < 1e7 ? value : 0;
};

/** `rhombus;html=1;` as a map; a name without a value stands for itself. */
export function styleOf(text: string): Map<string, string> {
  const style = new Map<string, string>();
  for (const part of text.split(';')) {
    const cut = part.indexOf('=');
    if (part.trim() !== '') {
      style.set((cut === -1 ? part : part.slice(0, cut)).trim(), cut === -1 ? '' : part.slice(cut + 1));
    }
  }
  return style;
}

export function cellOf(shell: XmlElement): Omit<Cell, 'kind'> | null {
  const cell = shell.name === 'mxCell' ? shell : shell.children.find(({ name }) => name === 'mxCell');
  const id = shell.attributes.get('id')?.value ?? cell?.attributes.get('id')?.value;
  if (cell === undefined || id === undefined) {
    return null;
  }
  const of = (name: string): string => cell.attributes.get(name)?.value ?? '';
  const style = styleOf(of('style'));
  const label = (shell === cell ? shell.attributes.get('value') : shell.attributes.get('label'))?.value ?? '';
  return {
    id,
    name: labelText(label, style),
    parent: of('parent'),
    source: of('source'),
    target: of('target'),
    style,
    styleText: of('style'),
    shell,
    cell,
    geometry: cell.children.find(({ name }) => name === 'mxGeometry') ?? null,
  };
}

export function readPage(model: string): Page {
  const top = scanXml(model);
  const root = top.children.find(({ name }) => name === 'root');
  const cells = new Map<string, Cell>();
  const read = (root?.children ?? []).map(cellOf).filter((cell) => cell !== null);
  const arrows = new Set(read.filter(({ cell }) => cell.attributes.get('edge')?.value === '1').map(({ id }) => id));
  for (const cell of read) {
    const box = cell.cell.attributes.get('vertex')?.value === '1';
    cells.set(cell.id, { ...cell, kind: arrows.has(cell.id) ? 'arrow' : !box ? 'other' : arrows.has(cell.parent) ? 'label' : 'box' });
  }
  const labels = new Map<string, Cell[]>();
  const holders = new Set<string>();
  for (const cell of cells.values()) {
    if (cell.kind === 'box') {
      holders.add(cell.parent);
    } else if (cell.kind === 'label' && cell.name !== '') {
      const on = labels.get(cell.parent) ?? [];
      labels.set(cell.parent, on);
      on.push(cell);
    }
  }
  return { model, root: root ?? top, cells, labels, holders };
}

/** The cells around a cell, the nearest first. A file whose cells lie in a circle ends the way. */
export function parentsOf(page: Page, cell: Cell): Cell[] {
  const found = new Set<Cell>();
  for (let next = page.cells.get(cell.parent); next !== undefined && next !== cell && !found.has(next) && found.size < 100; next = page.cells.get(next.parent)) {
    found.add(next);
  }
  return [...found];
}

function size(cell: Cell): { readonly w: number; readonly h: number } {
  return { w: number(cell.geometry, 'width'), h: number(cell.geometry, 'height') };
}

/** Where a box, or the space of an arrow's points, begins on the page. */
export function originOf(page: Page, cell: Cell): Point {
  let x = 0;
  let y = 0;
  const way = [cell, ...parentsOf(page, cell)].filter(({ kind }) => kind === 'box' || kind === 'label');
  for (const [at, step] of way.entries()) {
    const relative = step.geometry?.attributes.get('relative')?.value === '1';
    const around = relative && way[at + 1] !== undefined ? size(way[at + 1]!) : { w: 1, h: 1 };
    const offset = relative ? (step.geometry?.children.find((child) => child.attributes.get('as')?.value === 'offset') ?? null) : null;
    x += number(step.geometry, 'x') * (relative ? around.w : 1) + number(offset, 'x');
    y += number(step.geometry, 'y') * (relative ? around.h : 1) + number(offset, 'y');
  }
  return { x, y };
}

export function boxOf(page: Page, cell: Cell): Box {
  return { ...originOf(page, cell), ...size(cell) };
}

/** The points an arrow is led through, and its loose ends. */
export function arrowPoints(page: Page, arrow: Cell): { readonly way: Point[]; readonly start: Point | null; readonly end: Point | null } {
  const origin = originOf(page, arrow);
  const at = (point: XmlElement): Point => ({ x: origin.x + number(point, 'x'), y: origin.y + number(point, 'y') });
  const children = arrow.geometry?.children ?? [];
  const named = (as: string): Point | null => {
    const found = children.find((child) => child.name === 'mxPoint' && child.attributes.get('as')?.value === as);
    return found === undefined ? null : at(found);
  };
  const points = children.find((child) => child.name === 'Array' && child.attributes.get('as')?.value === 'points');
  return { way: (points?.children ?? []).filter(({ name }) => name === 'mxPoint').map(at), start: named('sourcePoint'), end: named('targetPoint') };
}

/** An arrow's name: its own, else that of the text on it. */
export function arrowName(page: Page, arrow: Cell): string {
  return arrow.name !== '' ? arrow.name : (page.labels.get(arrow.id)?.[0]?.name ?? '');
}
