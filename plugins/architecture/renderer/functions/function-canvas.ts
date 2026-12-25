import type { Block, Connection, Pair } from '../../shared/functions/function-picture';
import { folderOf, layOut, type Layout } from '../../shared/functions/lanes';
import type { DrawnLine, Rect, Route } from '../../shared/functions/lines';
import { button, el, svg } from '../dom';
import { chosenStep, drawnPairs, fileName, marksOnBox, marksOnLine, reachText, shortLabel, toneOf, type Acts, type Shown } from './shown';

const idOf = ({ from, to }: Pair): string => `${from}>${to}`;

function stand(node: HTMLElement, { x, y, w, h }: Rect): HTMLElement {
  Object.assign(node.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
  return node;
}

/** Draws lanes, lines, boxes and labels. Boxes and labels are buttons. */
export function drawFunction(acts: Acts, shown: Shown, room: number): HTMLElement {
  const { picture } = shown;
  const byId = new Map(picture.connections.map((connection) => [connection.id, connection]));
  const pairs = new Map(drawnPairs(shown).map((pair) => [idOf(pair), pair]));
  const first = (pair: Pair): Connection => byId.get(pair.connections[0]!)!;
  const routes = [...pairs].map(([id, pair]): Route => ({ id, from: pair.from, to: pair.to, text: shortLabel(first(pair)), second: hasSecondLine(pair, first(pair)), strong: pair.onMainWay, numbered: pair.onMainWay, tone: toneOf(shown, pair) }));
  const layout = layOut(picture, room, routes);
  const root = el('div', 'function-canvas');
  Object.assign(root.style, { width: `${layout.width}px`, height: `${layout.height}px` });
  picture.lanes.forEach((lane, at) => root.append(stand(el('div', 'function-lane', el('strong', '', lane.title), ' ', el('span', '', folderOf(lane))), layout.lanes[at]!)));
  root.append(linesOf(layout));
  picture.blocks.forEach((block) => root.append(stand(boxOf(acts, shown, block), layout.boxes.get(block.name)!)));
  for (const { route, label } of layout.lines) {
    const pair = pairs.get(route.id)!;
    root.append(stand(labelOf(acts, shown, pair, first(pair)), label));
  }
  return root;
}

const TONES = ['weak', 'way', 'lit'] as const;

function linesOf({ lines, width, height }: Layout): SVGElement {
  const root = svg('svg', { class: 'function-lines', width: String(width), height: String(height), 'aria-hidden': 'true' });
  // The strong ones lie on top, the lit one above all.
  const layer = ({ route }: DrawnLine): number => TONES.indexOf(route.tone ?? 'weak');
  for (const { route, path, arrow } of [...lines].reverse().sort((a, b) => layer(a) - layer(b))) {
    const name = `function-line is-${route.tone ?? 'weak'}`;
    root.append(svg('path', { class: name, d: path }), svg('path', { class: name, d: arrow }));
  }
  return root;
}

function boxOf(acts: Acts, shown: Shown, block: Block): HTMLElement {
  const { t } = acts.api.i18n;
  const { name, standing } = block;
  const step = chosenStep(shown);
  const marks = marksOnBox(shown, name);
  const { text, tip, isCode } = underName(acts, block);
  const node = button('function-box', () => acts.show({ chosen: { kind: 'block', name } }), marks === null ? null : el('span', 'function-number', marks), el('strong', '', name), text);
  node.classList.toggle('is-group', standing === 'plugins');
  node.classList.toggle('is-missing', !isCode && standing !== 'plugins');
  node.classList.toggle('is-lit', step?.from === name || step?.to === name);
  node.title = block.at !== null && acts.isEdited(block.at.file) ? `${tip}\n${t('architecture.edited.file')}` : tip;
  node.dataset['architectureKey'] = `block|${name}`;
  node.setAttribute('aria-pressed', String(shown.chosen?.kind === 'block' && shown.chosen.name === name));
  return node;
}

/** The small line in a box: where the component stands, or why there is no such place. */
function underName(acts: Acts, { standing, at, listeners }: Block): { readonly text: HTMLElement; readonly tip: string; readonly isCode: boolean } {
  const { icon } = acts.api.ui;
  const { t } = acts.api.i18n;
  if (standing === 'plugins') {
    return { text: el('span', 'function-box-file', t('architecture.block.listen', { n: new Set(listeners.map(({ name }) => name)).size })), tip: t('architecture.block.plugins'), isCode: false };
  }
  if (at === null) {
    const key = standing === 'several' ? 'several' : 'missing';
    return { text: el('span', 'function-box-file', icon('circle-alert', 14), t(`architecture.block.${key}`)), tip: t(`architecture.block.${key}_long`), isCode: false };
  }
  const edited = acts.isEdited(at.file) ? icon('pencil', 12) : null;
  return { text: el('span', 'function-box-file is-code', el('span', '', fileName(at.file)), `:${at.line}`, edited), tip: `${at.file}:${at.line}`, isCode: true };
}

/** What stands small under a label: how it is reached unless by a plain call, and how many more there are. */
const hasSecondLine = ({ connections }: Pair, first: Connection): boolean => first.reach !== 'direct' || connections.length > 1;

function labelOf(acts: Acts, shown: Shown, pair: Pair, first: Connection): HTMLElement {
  const { t } = acts.api.i18n;
  const how = reachText(acts.api, first);
  const n = pair.connections.length - 1;
  const second = first.reach === 'direct' ? t('architecture.reach.only_more', { n }) : n === 0 ? how : t('architecture.reach.more', { how, n });
  const marks = marksOnLine(shown, pair);
  const tone = toneOf(shown, pair);
  const node = button(
    'function-label',
    () => acts.show({ chosen: { kind: 'connection', id: first.id } }),
    marks === null ? null : el('span', 'function-number', marks),
    el('span', 'function-label-name', shortLabel(first)),
    hasSecondLine(pair, first) ? el('span', 'function-label-how', second) : null,
  );
  node.classList.toggle('is-weak', tone === 'weak');
  node.title = t('architecture.reach.said', { from: pair.from, to: pair.to, label: first.label, how });
  node.setAttribute('aria-label', node.title);
  node.dataset['architectureKey'] = `line|${idOf(pair)}`;
  node.setAttribute('aria-pressed', String(tone === 'lit'));
  return node;
}
