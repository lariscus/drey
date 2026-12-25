import type { Part, SystemLink, Taking } from '../../shared/functions/system-picture';
import { button, el } from '../dom';
import { code, documentButton, folded, foldedUnder, heading, placeLink, titleOf } from '../functions/panel-parts';
import type { PanelActs } from '../functions/shown';
import { countText, sizeText, type ChosenPart, type ShownSystem } from './system-canvas';

const FILES_AT_FIRST = 6;
const CHANNELS_AT_FIRST = 12;

export interface SystemActs extends PanelActs {
  choose(chosen: ChosenPart): void;
  /** The picture of a function, with one of its components picked. */
  showFunction(id: string, block: string): void;
}

/** What is picked in the picture of the whole project. */
export function drawSystemPanel(acts: SystemActs, { picture, chosen }: ShownSystem): readonly HTMLElement[] {
  const part = chosen?.kind === 'part' ? picture.parts.find(({ name }) => name === chosen.name) : undefined;
  const link = chosen?.kind === 'link' ? picture.links.find(({ id }) => id === chosen.id) : undefined;
  return part !== undefined ? partOf(acts, picture.links, part) : link !== undefined ? linkOf(acts, link) : [el('p', 'function-quiet', acts.api.i18n.t('architecture.system.hint'))];
}

/** One part: its size, the functions that lead into it, its connections and its files. */
function partOf(acts: SystemActs, links: readonly SystemLink[], part: Part): readonly HTMLElement[] {
  const { t } = acts.api.i18n;
  const side = (title: string, own: readonly SystemLink[], other: 'from' | 'to'): readonly HTMLElement[] => (own.length === 0 ? [] : [heading(title), ...own.map((link) => linkRow(acts, link, link[other]))]);
  const functions = part.functions.map(({ id, name, blocks }) => {
    const row = button('function-link', () => acts.showFunction(id, blocks[0]!), el('span', 'function-down', name), el('div', 'function-small', blocks.join(', ')));
    row.title = t('architecture.system.down', { name });
    return row;
  });
  return [
    titleOf(el('h2', '', part.name), ''),
    el('p', '', part.does),
    el('p', 'function-quiet', sizeText(acts.api, part)),
    ...part.folders.map((folder) => el('div', '', code(folder))),
    heading(t('architecture.system.functions')),
    ...(functions.length === 0 ? [el('p', 'function-quiet', t('architecture.system.no_functions'))] : functions),
    ...side(t('architecture.system.reaches'), links.filter(({ from }) => from === part.name), 'to'),
    ...side(t('architecture.system.reached'), links.filter(({ to }) => to === part.name), 'from'),
    heading(t('architecture.system.most')),
    folded(acts, part.most.map((one) => fileRow(acts, one, t('architecture.system.used', { n: one.count }))), FILES_AT_FIRST),
    documentButton(acts, part.page, 1),
  ];
}

function linkRow(acts: SystemActs, link: SystemLink, name: string): HTMLElement {
  const count = countText(acts.api, link);
  const text = link.kind === 'imports' ? count : `${count}, ${acts.api.i18n.t(`architecture.system.${link.kind}`)}`;
  return button('function-link', () => acts.choose({ kind: 'link', id: link.id }), name, ' ', el('span', 'function-small', text));
}

const fileRow = (acts: SystemActs, { at }: Taking, note: string): HTMLElement => {
  const link = placeLink(acts, at);
  link.textContent = at.file.slice(at.file.lastIndexOf('/') + 1);
  return el('div', 'function-row', link, el('span', '', note));
};

/** One connection: what its number counts, and the files or the channels behind it. */
function linkOf(acts: SystemActs, link: SystemLink): readonly HTMLElement[] {
  const { t } = acts.api.i18n;
  const isChannel = link.kind === 'asks' || link.kind === 'tells';
  const rows = link.taking.map((one) => (isChannel ? el('div', 'function-row', code(one.name), placeLink(acts, one.at)) : fileRow(acts, one, t('architecture.system.imported', { n: one.count }))));
  const title = isChannel ? t('architecture.system.channels') : link.taking.length < link.count ? t('architecture.system.some_files', { n: link.taking.length }) : t('architecture.system.all_files');
  return [
    titleOf(el('h2', '', countText(acts.api, link)), t(`architecture.system.${link.kind}`)),
    el('p', '', t('architecture.way_list.between', { from: link.from, to: link.to })),
    el('p', 'function-quiet', t(`architecture.system.${link.kind}_text`)),
    heading(title),
    isChannel ? foldedUnder(acts, rows, t('architecture.panel.more', { n: rows.length - CHANNELS_AT_FIRST }), CHANNELS_AT_FIRST) : folded(acts, rows, FILES_AT_FIRST),
  ];
}
