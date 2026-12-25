import type { Rect } from '../../shared/functions/curves';
import type { Connection, Mark } from '../../shared/functions/function-picture';
import type { Layout } from '../../shared/functions/lanes';
import type { DrawnLine } from '../../shared/functions/lines';
import { shortLabel } from '../../shared/functions/shown';
import { button, el, svg } from '../dom';
import { reachText, type Acts } from './shown';

/** What every kind of picture is drawn with: its ground, its lines and its labels. */

export function stand(node: HTMLElement, { x, y, w, h }: Rect): HTMLElement {
  Object.assign(node.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
  return node;
}

/** The ground with the lanes and the lines; boxes and labels are put on it. */
export function canvasOf(layout: Layout, lanes: readonly { readonly title: string; readonly folder: string }[]): HTMLElement {
  const root = el('div', 'function-canvas');
  Object.assign(root.style, { width: `${layout.width}px`, height: `${layout.height}px` });
  lanes.forEach(({ title, folder }, at) => root.append(stand(el('div', 'function-lane', el('strong', '', title), ' ', el('span', '', folder)), layout.lanes[at]!)));
  root.append(linesOf(layout));
  return root;
}

const TONES = ['weak', 'way', 'lit'] as const;

function linesOf({ lines, width, height }: Layout): SVGElement {
  const root = svg('svg', { class: 'function-lines', width: String(width), height: String(height), 'aria-hidden': 'true' });
  // The strong ones lie on top, the lit one above all.
  const layer = ({ route }: DrawnLine): number => TONES.indexOf(route.tone ?? 'way');
  for (const { route, path, arrow } of [...lines].reverse().sort((a, b) => layer(a) - layer(b))) {
    const name = `function-line is-${route.tone ?? 'way'}${route.mark === undefined ? '' : ` is-${route.mark}`}`;
    root.append(svg('path', { class: name, d: path }), svg('path', { class: `${name} is-arrow`, d: arrow }));
  }
  return root;
}

export interface LabelLook {
  readonly key: string;
  readonly name: string;
  readonly second: string | null;
  /** The whole of what it says. */
  readonly tip: string;
  readonly marks: string | null;
  readonly isWeak: boolean;
  readonly isPressed: boolean;
  readonly mark?: Mark | undefined;
}

export function labelNode({ key, name, second, tip, marks, isWeak, isPressed, mark }: LabelLook, onClick: () => void): HTMLElement {
  const node = button('function-label', onClick, marks === null ? null : el('span', 'function-number', marks), el('span', 'function-label-name', name), second === null ? null : el('span', 'function-label-how', second));
  node.classList.toggle('is-weak', isWeak);
  if (mark !== undefined) {
    node.classList.add(`is-${mark}`);
  }
  node.title = tip;
  node.setAttribute('aria-label', tip);
  node.setAttribute('aria-pressed', String(isPressed));
  node.dataset['architectureKey'] = key;
  return node;
}

/** The words on the line of some connections: the first one names it, and small under it stands how it is reached and how many more there are. */
export function wordsOf({ api }: Acts, first: Connection, count: number): Pick<LabelLook, 'name' | 'second' | 'tip'> {
  const { t } = api.i18n;
  const how = reachText(api, first);
  const n = count - 1;
  const second = first.mark !== undefined ? (first.mark === 'new' ? null : t(`architecture.picture.${first.mark}`)) : first.reach === 'direct' ? (n === 0 ? null : t('architecture.reach.only_more', { n })) : n === 0 ? how : t('architecture.reach.more', { how, n });
  return { name: shortLabel(first), second, tip: t('architecture.reach.said', { from: first.from, to: first.to, label: first.label, how }) };
}
