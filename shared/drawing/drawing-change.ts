/**
 * What the Assistant says about a drawing, carried out in its XML: rename, add, connect, remove. Only the text of the
 * named parts is exchanged; places, styles, layers and whatever Drey does not know stay as they are written.
 */
import { arrowName, cellOf, originOf, parentsOf, readPage, styleOf, type Cell, type Page } from './drawing-cells';
import { idText, quotedText } from './drawing-list';
import { freePlace } from './free-place';
import { newLabel } from './label-text';
import { applyEdits, encodeAttribute, scanXml, withoutControls, type TextEdit } from './xml-scan';

export type DrawingChange =
  | { readonly do: 'rename'; readonly id: string; readonly name: string }
  /** `as`: how the changes after this one call the new box. `near`: the box it stands beside. */
  | { readonly do: 'add'; readonly name: string; readonly near?: string; readonly as?: string }
  | { readonly do: 'connect'; readonly from: string; readonly to: string; readonly name?: string }
  | { readonly do: 'remove'; readonly id: string };

/** A change that cannot be made; the text says why, to the model. */
export class ChangeRefused extends Error {}

const DEFAULT_BOX = 'rounded=0;whiteSpace=wrap;html=1;';
const DEFAULT_ARROW = 'endArrow=classic;html=1;';
/** A new box takes the look of a plain one, not of a decision, a picture or a frame. */
const NOT_PLAIN = ['shape', 'rhombus', 'ellipse', 'image', 'text', 'swimlane', 'group', 'container', 'edgeLabel', 'line', 'triangle', 'points', 'childLayout'];
/** Where an arrow leaves and enters is its own; what is copied is its look. */
const OWN_OF_ARROW = /^(?:exit|entry)(?:X|Y|Dx|Dy|Perimeter)$/;

/** The cells as they stand after the changes so far. */
interface ChangedPage extends Page {
  readonly cells: Map<string, Cell>;
}

const changeable = (page: Page): ChangedPage => ({ ...page, cells: new Map(page.cells) });

/** What stands in a layer that is hidden or locked is not to be seen, or not to be moved. */
const isOpenLayer = ({ cell, style }: Cell): boolean => cell.attributes.get('visible')?.value !== '0' && style.get('locked') !== '1';

class Changing {
  private readonly names = new Map<string, string>();
  readonly done: string[] = [];
  private page: ChangedPage;
  /** Changes that are not in the page's text yet, and the cells whose place in it they move. */
  private edits: TextEdit[] = [];
  private readonly touched = new Set<string>();

  constructor(page: Page) {
    this.page = changeable(page);
  }

  get model(): string {
    this.settle();
    return this.page.model;
  }

  /** Writes the changes so far into the text and reads it again: not after each, a large page takes its time. */
  private settle(): void {
    if (this.edits.length > 0) {
      this.page = changeable(readPage(applyEdits(this.page.model, this.edits)));
      this.edits = [];
      this.touched.clear();
    }
  }

  carryOut(change: DrawingChange): void {
    switch (change.do) {
      case 'rename':
        return this.rename(this.cell(change.id), change.name);
      case 'add':
        return this.add(change);
      case 'connect':
        return this.connect(this.box(change.from), this.box(change.to), change.name ?? '');
      case 'remove':
        return this.remove(this.cell(change.id));
    }
  }

  private cell(name: string): Cell {
    const cell = this.page.cells.get(this.names.get(name) ?? name);
    if (cell === undefined || cell.kind === 'other') {
      throw new ChangeRefused(`there is no box or arrow with the id ${JSON.stringify(name)} on this page`);
    }
    return cell;
  }

  private box(name: string): Cell {
    const cell = this.cell(name);
    if (cell.kind !== 'box') {
      throw new ChangeRefused(`${JSON.stringify(name)} is an arrow; an arrow joins two boxes`);
    }
    return cell;
  }

  private rename(named: Cell, name: string): void {
    // The text on an arrow may be a cell of its own.
    const cell = named.kind === 'arrow' && named.name === '' ? (this.page.labels.get(named.id)?.[0] ?? named) : named;
    if (this.touched.has(cell.id)) {
      this.settle();
      return this.rename(this.page.cells.get(named.id)!, name);
    }
    const key = cell.shell === cell.cell ? 'value' : 'label';
    const old = cell.shell.attributes.get(key);
    const written = encodeAttribute(newLabel(old?.value ?? '', name, cell.style));
    const { named: at } = cell.shell;
    this.done.push(`Renamed ${idText(named.id)}: ${quotedText(named.kind === 'arrow' ? arrowName(this.page, named) : named.name)} is now ${quotedText(name)}.`);
    this.edits.push(old === undefined ? { from: at, to: at, text: ` ${key}="${written}"` } : { from: old.from, to: old.to, text: written });
    this.touched.add(cell.id);
    this.page.cells.set(cell.id, { ...cell, name });
    if (cell.kind === 'label') {
      this.settle();
    }
  }

  private add(change: Extract<DrawingChange, { do: 'add' }>): void {
    if (change.as !== undefined && (this.names.has(change.as) || this.page.cells.has(change.as))) {
      throw new ChangeRefused(`the name ${JSON.stringify(change.as)} is taken; choose another \`as\``);
    }
    const near = change.near === undefined ? null : this.box(change.near);
    const like = this.plainBox(near);
    const size = boxSize(like, change.name);
    const place = freePlace(this.page, near, size);
    const layer = this.layerOf(near);
    // The frame around `near` takes the box in, unless its layer is closed.
    const isWithin = near !== null && parentsOf(this.page, near).some(({ id }) => id === layer);
    const parent = isWithin ? (place.parent ?? layer) : layer;
    const around = this.page.cells.get(parent);
    const origin = around?.kind === 'box' ? originOf(this.page, around) : { x: 0, y: 0 };
    const style = like?.styleText ?? DEFAULT_BOX;
    const id = this.newId();
    const [x, y] = [Math.round(place.x - origin.x), Math.round(place.y - origin.y)];
    this.insert(
      'box',
      `<mxCell id="${id}" value="${encodeAttribute(newLabel('', change.name, styleOf(style)))}" style="${encodeAttribute(style)}" vertex="1" parent="${encodeAttribute(parent)}">` +
        `<mxGeometry x="${x}" y="${y}" width="${size.w}" height="${size.h}" as="geometry"/></mxCell>`,
    );
    this.names.set(change.as ?? id, id);
    this.done.push(`Added the box ${id} ${quotedText(change.name)}${near === null ? '' : ` beside ${idText(near.id)}`}.`);
  }

  private connect(from: Cell, to: Cell, name: string): void {
    const arrows = [...this.page.cells.values()].filter(({ kind }) => kind === 'arrow');
    const like = arrows.find(({ source, target }) => source === from.id || target === from.id) ?? arrows[0];
    const look = like === undefined ? DEFAULT_ARROW : [...styleOf(like.styleText)].filter(([key]) => !OWN_OF_ARROW.test(key)).map(([key, value]) => (value === '' ? key : `${key}=${value}`)).join(';');
    // A label is written as HTML only where the look says so.
    const style = look === '' || look.endsWith(';') ? look : `${look};`;
    const id = this.newId();
    const parent = from.parent === to.parent ? from.parent : this.layerOf(from);
    this.insert(
      'arrow',
      `<mxCell id="${id}" value="${encodeAttribute(newLabel('', name, styleOf(style)))}" style="${encodeAttribute(style)}" edge="1" parent="${encodeAttribute(parent)}" source="${encodeAttribute(from.id)}" target="${encodeAttribute(to.id)}">` +
        '<mxGeometry relative="1" as="geometry"/></mxCell>',
    );
    this.done.push(`Connected ${idText(from.id)} -> ${idText(to.id)} with the arrow ${id}${name === '' ? '' : ` ${quotedText(name)}`}.`);
  }

  /** Whatever lies in the part goes with it, and every arrow that ends at something that goes. */
  private remove(cell: Cell): void {
    this.settle();
    const hanging = new Map<string, string[]>();
    for (const { id, kind, parent, source, target } of this.page.cells.values()) {
      for (const at of kind === 'arrow' ? [parent, source, target] : [parent]) {
        hanging.set(at, hanging.get(at) ?? []);
        hanging.get(at)!.push(id);
      }
    }
    const gone = new Set([cell.id]);
    // A set is walked to its end, also through what is added on the way.
    for (const id of gone) {
      hanging.get(id)?.forEach((one) => gone.add(one));
    }
    const cells = [...gone].map((id) => this.page.cells.get(id)!);
    const with_ = cells.filter(({ id, kind }) => id !== cell.id && kind !== 'label');
    this.done.push(`Removed ${idText(cell.id)}${with_.length === 0 ? '' : `, and with it ${with_.map(({ id, kind }) => `the ${kind} ${idText(id)}`).join(', ')}`}.`);
    this.edits = cells.map(({ shell }) => ({ from: shell.from, to: shell.to, text: '' }));
    this.settle();
  }

  private plainBox(near: Cell | null): Cell | null {
    const plain = (cell: Cell): boolean => cell.kind === 'box' && !NOT_PLAIN.some((key) => cell.style.has(key)) && !this.page.holders.has(cell.id);
    return near !== null && plain(near) ? near : ([...this.page.cells.values()].find(plain) ?? null);
  }

  /** The cell's own layer, else the first; one that is hidden or locked only where there is no other. */
  private layerOf(cell: Cell | null): string {
    const own = cell === null ? undefined : parentsOf(this.page, cell).find(({ kind }) => kind === 'other');
    if (own !== undefined && isOpenLayer(own)) {
      return own.id;
    }
    const others = [...this.page.cells.values()].filter(({ kind }) => kind === 'other');
    const root = others.find(({ parent }) => parent === '');
    const layers = others.filter(({ parent }) => parent === root?.id);
    return (layers.find(isOpenLayer) ?? own ?? layers[0])?.id ?? '1';
  }

  private newId(): string {
    for (let count = 1; ; count++) {
      if (!this.page.cells.has(`drey-${count}`)) {
        return `drey-${count}`;
      }
    }
  }

  private insert(kind: 'box' | 'arrow', xml: string): void {
    const { inner } = this.page.root;
    if (inner === null || this.page.root.name !== 'root') {
      throw new ChangeRefused('this page has no place for a box; open it in the editor and save it once');
    }
    this.edits.push({ from: inner.to, to: inner.to, text: xml });
    const cell = { ...cellOf(scanXml(xml))!, kind };
    this.page.cells.set(cell.id, cell);
    this.touched.add(cell.id);
  }
}

function boxSize(like: Cell | null, name: string): { readonly w: number; readonly h: number } {
  const of = (key: string, otherwise: number): number => {
    const value = Number.parseFloat(like?.geometry?.attributes.get(key)?.value ?? '');
    return Number.isFinite(value) && value > 0 && value < 2000 ? value : otherwise;
  };
  const font = Number.parseFloat(like?.style.get('fontSize') ?? '') || 12;
  return { w: Math.round(Math.max(like === null ? 120 : Math.min(of('width', 120), 240), Math.min(name.length * font * 0.6 + 30, 320))), h: Math.round(of('height', 60)) };
}

/** The page after the changes, and what each did. Either all of them are made or, with a {@link ChangeRefused}, none. */
export function changePage(model: string, changes: readonly DrawingChange[]): { readonly model: string; readonly done: readonly string[] } {
  const changing = new Changing(readPage(model));
  changes.forEach((change, at) => {
    try {
      changing.carryOut('name' in change && change.name !== undefined ? { ...change, name: withoutControls(change.name) } : change);
    } catch (error) {
      throw error instanceof ChangeRefused ? new ChangeRefused(`change ${at + 1} (${change.do}): ${error.message}`) : error;
    }
  });
  return { model: changing.model, done: changing.done };
}
