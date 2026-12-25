import type { Block } from '../../shared/functions/function-picture';
import { folderOf, layOut } from '../../shared/functions/lanes';
import { chosenStep, drawnPairs, firstOf, marksOnBox, marksOnLine, pairId, routesOf, type Shown } from '../../shared/functions/shown';
import { button, el } from '../dom';
import { canvasOf, labelNode, stand, wordsOf } from './canvas-parts';
import { fileName, type Acts } from './shown';

/** Draws lanes, lines, boxes and labels. Boxes and labels are buttons. */
export function drawFunction(acts: Acts, shown: Shown, room: number): HTMLElement {
  const { picture } = shown;
  const pairs = new Map(drawnPairs(shown).map((pair) => [pairId(pair), pair]));
  const layout = layOut(picture, room, routesOf(shown));
  const root = canvasOf(layout, picture.lanes.map((lane) => ({ title: lane.title, folder: folderOf(lane) })));
  picture.blocks.forEach((block) => root.append(stand(boxOf(acts, shown, block), layout.boxes.get(block.name)!)));
  for (const { route, label } of layout.lines) {
    const pair = pairs.get(route.id)!;
    const first = firstOf(pair, picture);
    const look = { ...wordsOf(acts, first, pair.connections.length), key: `line|${route.id}`, marks: marksOnLine(shown, pair), isWeak: route.tone === 'weak', isPressed: route.tone === 'lit', mark: first.mark };
    root.append(stand(labelNode(look, () => acts.show({ chosen: { kind: 'connection', id: first.id } })), label));
  }
  return root;
}

function boxOf(acts: Acts, shown: Shown, block: Block): HTMLElement {
  const { t } = acts.api.i18n;
  const { name, standing } = block;
  const step = chosenStep(shown);
  const marks = marksOnBox(shown, name);
  const { text, tip, isCode } = block.mark === undefined && block.isWrong !== true ? underName(acts, block) : underMark(acts, block);
  const node = button('function-box', () => acts.show({ chosen: { kind: 'block', name } }), marks === null ? null : el('span', 'function-number', marks), el('strong', '', name), text);
  node.classList.toggle('is-group', standing === 'plugins');
  node.classList.toggle('is-missing', !isCode && standing !== 'plugins');
  if (block.mark !== undefined) {
    node.classList.add(`is-${block.mark}`);
  }
  node.classList.toggle('is-lit', step?.from === name || step?.to === name);
  node.title = block.at !== null && acts.isEdited(block.at.file) ? `${tip}\n${t('architecture.edited.file')}` : tip;
  node.dataset['architectureKey'] = `block|${name}`;
  node.setAttribute('aria-pressed', String(shown.chosen?.kind === 'block' && shown.chosen.name === name));
  return node;
}

/** With a change the small line says what it does to the component, and in red that it does not fit; the place is in the tooltip. */
function underMark(acts: Acts, block: Block): ReturnType<typeof underName> {
  const { t } = acts.api.i18n;
  const { mark = 'changes', isWrong, at } = block;
  const tip = at === null ? t('architecture.block.planned_long') : `${at.file}:${at.line}`;
  if (isWrong === true) {
    return { text: el('span', 'function-box-file is-wrong', acts.api.ui.icon('circle-alert', 14), t('architecture.block.wrong')), tip: `${t('architecture.block.wrong_long')}\n${tip}`, isCode: true };
  }
  return { text: el('span', 'function-box-file is-mark', t(mark === 'new' ? 'architecture.picture.planned' : `architecture.picture.${mark}`)), tip, isCode: true };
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
