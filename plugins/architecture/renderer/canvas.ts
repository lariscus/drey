import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { layOut, type DrawnLink, type Lane, type Layout, type Rect, type Sizes } from '../shared/layout';
import type { Component, Link, Picture, Rest } from '../shared/picture';
import { CHAR, linesOf } from '../shared/text-room';
import { button, el, named, svg } from './dom';
import { folderName, linkSaid, linkWords, subOf } from './words';

/** What is chosen in the picture. */
export type Chosen = { readonly kind: 'component'; readonly id: string } | { readonly kind: 'link'; readonly from: string; readonly to: string } | { readonly kind: 'rest'; readonly rest: Rest };

const LINE = { name: 20, small: 16 };

function sizesFor(api: DreyPluginApi): Sizes {
  return {
    box: (component, width) => {
      const sub = subOf(api, component);
      return 16 + linesOf(component.label, CHAR.name, width - 20) * LINE.name + linesOf(sub.text, sub.isFile ? CHAR.code : CHAR.small, width - 20) * LINE.small;
    },
    label: (link, width) => {
      const { first, second, isName } = linkWords(api, link);
      return 10 + linesOf(first, isName ? CHAR.code : CHAR.small, width - 12) * LINE.small + (second === null ? 0 : linesOf(second, CHAR.small, width - 12) * LINE.small);
    },
    title: (folder, width) => 14 + linesOf(folderName(api, folder), CHAR.small + 0.8, width) * LINE.name,
  };
}

function stand(node: HTMLElement, { x, y, w, h }: Rect): HTMLElement {
  Object.assign(node.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
  return node;
}

/** Draws a picture as wide as the room there is. What is chosen is marked afterwards, so nothing moves with a click. */
export class Canvas {
  readonly element: HTMLElement;
  private readonly layout: Layout;
  private readonly nodes = new Map<string, HTMLElement>();
  private readonly lines: { readonly link: Link; readonly nodes: readonly Element[] }[] = [];

  constructor(
    private readonly api: DreyPluginApi,
    private readonly picture: Picture,
    room: number,
    private readonly choose: (chosen: Chosen) => void,
  ) {
    this.layout = layOut(picture, room, sizesFor(api));
    const { width, height, lanes, links, rests } = this.layout;
    this.element = el('div', 'architecture-canvas');
    this.element.setAttribute('role', 'group');
    this.element.setAttribute('aria-label', api.i18n.t('architecture.picture.label'));
    Object.assign(this.element.style, { width: `${width}px`, height: `${height}px` });
    this.element.append(...lanes.map((lane) => stand(this.lane(lane), lane.rect)), this.drawLines(links, width, height));
    this.element.append(...lanes.map((lane) => stand(this.title(lane), { ...lane.rect, h: 34 })));
    for (const component of [...picture.left, ...picture.middle, ...picture.right]) {
      this.element.append(stand(this.box(component), this.layout.boxes.get(component.id)!));
    }
    links.forEach((one) => this.element.append(this.label(one)));
    rests.forEach(({ rest, rect, inLane }) => this.element.append(stand(this.rest(rest, inLane), rect)));
  }

  /** Marks what is chosen, with its lines; the other lines step back. */
  mark(chosen: Chosen | null): void {
    const isLit = ({ from, to }: Link): boolean => (chosen?.kind === 'component' ? from === chosen.id || to === chosen.id : chosen?.kind === 'link' && from === chosen.from && to === chosen.to);
    // In a picture of one component all lines are its own: nothing would be told apart.
    const hasOthers = this.lines.some(({ link }) => isLit(link)) && this.lines.some(({ link }) => !isLit(link));
    this.lines.forEach(({ link, nodes }) =>
      nodes.forEach((node) => {
        node.classList.toggle('is-lit', hasOthers && isLit(link));
        node.classList.toggle('is-weak', hasOthers && !isLit(link));
      }),
    );
    const key = chosen === null ? '' : keyOf(chosen);
    this.nodes.forEach((node, own) => node.setAttribute('aria-pressed', String(own === key)));
  }

  reveal(id: string): void {
    this.nodes.get(`component|${id}`)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }

  private keep(chosen: Chosen, node: HTMLElement): HTMLElement {
    node.dataset['architectureKey'] = keyOf(chosen);
    node.setAttribute('aria-pressed', 'false');
    this.nodes.set(keyOf(chosen), node);
    return node;
  }

  private lane({ side }: Lane): HTMLElement {
    return el('div', `architecture-lane is-${side}`);
  }

  private title({ folder, side }: Lane): HTMLElement {
    const { t } = this.api.i18n;
    const isRest = side !== 'middle' && folder === '' && !this.picture[side].some((one) => one.folder === '');
    const own = this.picture[side].find((one) => one.folder === folder);
    const text = isRest ? '' : folder === '' && own?.standing !== 'code' ? t('architecture.picture.no_folder') : folderName(this.api, folder);
    return named('span', 'architecture-lane-title', text);
  }

  private drawLines(links: readonly DrawnLink[], width: number, height: number): SVGElement {
    const root = svg('svg', { class: 'architecture-lines', width: String(width), height: String(height), 'aria-hidden': 'true' });
    for (const { link, path, arrow } of links) {
      const name = `architecture-line ${lookOf(link)}`.trim();
      const nodes = [svg('path', { class: name, d: path }), svg('path', { class: `${name} is-arrow`, d: arrow })];
      root.append(...nodes);
      this.lines.push({ link, nodes });
    }
    return root;
  }

  private box(component: Component): HTMLElement {
    const { id, label, file, standing, mark } = component;
    const chosen: Chosen = { kind: 'component', id };
    const sub = subOf(this.api, component);
    const node = button(`architecture-box is-${standing} ${mark === null ? '' : `is-${mark}`}`.trim(), () => this.choose(chosen), named('strong', '', label), named('span', sub.isFile ? 'architecture-sub is-file' : 'architecture-sub', sub.text));
    node.title = file ?? sub.text;
    return this.keep(chosen, node);
  }

  private label({ link, label }: DrawnLink): HTMLElement {
    const { from, to } = link;
    const chosen: Chosen = { kind: 'link', from, to };
    const { first, second, isName } = linkWords(this.api, link);
    const node = button(`architecture-label ${lookOf(link)}`.trim(), () => this.choose(chosen), isName ? named('code', '', first) : named('span', 'architecture-how', first), second === null ? null : named('span', 'architecture-how', second));
    node.title = linkSaid(this.api, link, this.nameOf(from), this.nameOf(to));
    node.setAttribute('aria-label', node.title);
    // As wide as its words, in the middle of its place: the line shows at both ends.
    return stand(el('div', 'architecture-label-place', this.keep(chosen, node)), label);
  }

  private rest(rest: Rest, inLane: boolean): HTMLElement {
    const { t } = this.api.i18n;
    const more = t('architecture.picture.more', { n: rest.names.length });
    const node = button(`architecture-rest ${inLane ? '' : 'is-folder'}`.trim(), () => this.choose({ kind: 'rest', rest }), inLane ? null : named('span', '', folderName(this.api, rest.folder)), el('span', 'architecture-count', inLane ? more : String(rest.names.length)));
    node.setAttribute('aria-label', `${folderName(this.api, rest.folder)}: ${more}`);
    return this.keep({ kind: 'rest', rest }, node);
  }

  private nameOf(id: string): string {
    return [...this.picture.middle, ...this.picture.left, ...this.picture.right].find((one) => one.id === id)?.label ?? id;
  }
}

function lookOf({ planned, ways }: Link): string {
  if (planned) {
    return 'is-planned';
  }
  const mark = ways[0]?.mark ?? null;
  return mark === null ? '' : `is-${mark}`;
}

const keyOf = (chosen: Chosen): string =>
  chosen.kind === 'component' ? `component|${chosen.id}` : chosen.kind === 'link' ? `link|${chosen.from}|${chosen.to}` : `rest|${chosen.rest.side}|${chosen.rest.folder}`;
