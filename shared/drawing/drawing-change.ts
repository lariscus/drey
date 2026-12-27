/**
 * What the Assistant says about a drawing, carried out in its XML: rename, add, connect, remove. Only the text of the
 * named parts is exchanged; places, styles, layers and whatever Drey does not know stay as they are written.
 */
import { arrowName, originOf, parentsOf, readPage, styleOf, type Cell, type Page } from './drawing-cells';
import { freePlace } from './free-place';
import { newLabel } from './label-text';
import { applyEdits, encodeAttribute, withoutControls, type TextEdit } from './xml-scan';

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

class Changing {
  private readonly names = new Map<string, string>();
  readonly done: string[] = [];

  constructor(private page: Page) {}

  get model(): string {
    return this.page.model;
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

  private edit(edits: readonly TextEdit[]): void {
    this.page = readPage(applyEdits(this.page.model, edits));
  }

  private rename(named: Cell, name: string): void {
    // The text on an arrow may be a cell of its own.
    const cell = named.kind === 'arrow' && named.name === '' ? (this.page.labels.get(named.id) ?? named) : named;
    const key = cell.shell === cell.cell ? 'value' : 'label';
    const old = cell.shell.attributes.get(key);
    const written = encodeAttribute(newLabel(old?.value ?? '', name, cell.style));
    const { named: at } = cell.shell;
    this.done.push(`Renamed ${named.id}: ${JSON.stringify(named.kind === 'arrow' ? arrowName(this.page, named) : named.name)} is now ${JSON.stringify(name)}.`);
    this.edit([old === undefined ? { from: at, to: at, text: ` ${key}="${written}"` } : { from: old.from, to: old.to, text: written }]);
  }

  private add(change: Extract<DrawingChange, { do: 'add' }>): void {
    if (change.as !== undefined && (this.names.has(change.as) || this.page.cells.has(change.as))) {
      throw new ChangeRefused(`the name ${JSON.stringify(change.as)} is taken; choose another \`as\``);
    }
    const near = change.near === undefined ? null : this.box(change.near);
    const like = this.plainBox(near);
    const size = boxSize(like, change.name);
    const place = freePlace(this.page, near, size);
    const parent = place.parent ?? this.layerOf(near);
    const around = this.page.cells.get(parent);
    const origin = around?.kind === 'box' ? originOf(this.page, around) : { x: 0, y: 0 };
    const style = like?.styleText ?? DEFAULT_BOX;
    const id = this.newId();
    const [x, y] = [Math.round(place.x - origin.x), Math.round(place.y - origin.y)];
    this.insert(
      `<mxCell id="${id}" value="${encodeAttribute(newLabel('', change.name, styleOf(style)))}" style="${encodeAttribute(style)}" vertex="1" parent="${encodeAttribute(parent)}">` +
        `<mxGeometry x="${x}" y="${y}" width="${size.w}" height="${size.h}" as="geometry"/></mxCell>`,
    );
    this.names.set(change.as ?? id, id);
    this.done.push(`Added the box ${id} ${JSON.stringify(change.name)}${near === null ? '' : ` beside ${near.id}`}.`);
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
      `<mxCell id="${id}" value="${encodeAttribute(newLabel('', name, styleOf(style)))}" style="${encodeAttribute(style)}" edge="1" parent="${encodeAttribute(parent)}" source="${encodeAttribute(from.id)}" target="${encodeAttribute(to.id)}">` +
        '<mxGeometry relative="1" as="geometry"/></mxCell>',
    );
    this.done.push(`Connected ${from.id} -> ${to.id} with the arrow ${id}${name === '' ? '' : ` ${JSON.stringify(name)}`}.`);
  }

  /** Whatever lies in the part goes with it, and every arrow that ends at something that goes. */
  private remove(cell: Cell): void {
    const gone = new Set([cell.id]);
    for (let before = 0; before !== gone.size; ) {
      before = gone.size;
      for (const { id, kind, parent, source, target } of this.page.cells.values()) {
        if (gone.has(parent) || (kind === 'arrow' && (gone.has(source) || gone.has(target)))) {
          gone.add(id);
        }
      }
    }
    const cells = [...gone].map((id) => this.page.cells.get(id)!);
    const with_ = cells.filter(({ id, kind }) => id !== cell.id && kind !== 'label');
    this.done.push(`Removed ${cell.id}${with_.length === 0 ? '' : `, and with it ${with_.map(({ id, kind }) => `the ${kind} ${id}`).join(', ')}`}.`);
    this.edit(cells.map(({ shell }) => ({ from: shell.from, to: shell.to, text: '' })));
  }

  private plainBox(near: Cell | null): Cell | null {
    const plain = (cell: Cell): boolean => cell.kind === 'box' && !NOT_PLAIN.some((key) => cell.style.has(key)) && ![...this.page.cells.values()].some(({ parent, kind }) => parent === cell.id && kind === 'box');
    return near !== null && plain(near) ? near : ([...this.page.cells.values()].find(plain) ?? null);
  }

  private layerOf(cell: Cell | null): string {
    const layer = cell === null ? undefined : parentsOf(this.page, cell).find(({ kind }) => kind === 'other');
    const { cells } = this.page;
    const root = [...cells.values()].find(({ kind, parent }) => kind === 'other' && parent === '');
    return layer?.id ?? [...cells.values()].find(({ kind, parent }) => kind === 'other' && parent === root?.id)?.id ?? '1';
  }

  private newId(): string {
    for (let count = 1; ; count++) {
      if (!this.page.cells.has(`drey-${count}`)) {
        return `drey-${count}`;
      }
    }
  }

  private insert(xml: string): void {
    const { inner } = this.page.root;
    if (inner === null || this.page.root.name !== 'root') {
      throw new ChangeRefused('this page has no place for a box; open it in the editor and save it once');
    }
    this.edit([{ from: inner.to, to: inner.to, text: xml }]);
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
