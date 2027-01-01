import type { Block, Connection, Neighbour } from '../../shared/functions/function-picture';
import type { Shown } from '../../shared/functions/shown';
import { button, el, setClosed } from '../dom';
import { insideBlock } from './inside-canvas';
import { drawMember } from './member-panel';
import { code, connectionLink, documentButton, folded, foldedUnder, heading, placeLink, shapesOf, titleOf } from './panel-parts';
import { reachText, type Acts } from './shown';

const MEMBERS_AT_FIRST = 8;
const PLACES_AT_FIRST = 6;

/** What is picked in the picture, in place of the way; null = the way stays, with the step that is picked. */
export function drawChosen(acts: Acts, shown: Shown): readonly HTMLElement[] | null {
  const { chosen, picture } = shown;
  const block = chosen?.kind === 'block' ? picture.blocks.find(({ name }) => name === chosen.name) : undefined;
  const connection = chosen?.kind === 'connection' ? picture.connections.find(({ id }) => id === chosen.id) : undefined;
  const inside = insideBlock(shown);
  const member = chosen?.kind === 'member' ? inside?.members.find(({ name }) => name === chosen.name) : undefined;
  if (inside !== undefined && member === undefined && connection === undefined) {
    return blockOf(acts, shown, inside);
  }
  const drawn = member !== undefined ? drawMember(acts, shown, inside!, member) : block !== undefined ? blockOf(acts, shown, block) : connection !== undefined ? connectionOf(acts, shown, connection) : null;
  if (drawn === null) {
    return null;
  }
  const back = button('function-link', () => acts.show({ chosen: null }), acts.api.ui.icon('arrow-left', 16), inside?.name ?? acts.api.i18n.t('architecture.way_list.title'));
  back.classList.add('is-back');
  back.dataset['architectureKey'] = 'back';
  return [back, ...drawn];
}

/** Everything about one component: where it stands, what it decides, its methods, and who is on its two sides. */
function blockOf(acts: Acts, shown: Shown, block: Block): readonly HTMLElement[] {
  const { t } = acts.api.i18n;
  const { name, standing, at, kind, lines, decides, doesNotDecide } = block;
  const said = [...(decides === '' ? [] : [heading(t('architecture.details.decides')), el('p', '', decides)]), ...(doesNotDecide === '' ? [] : [heading(t('architecture.details.not_decides')), el('p', '', doesNotDecide)])];
  const title = el('h2', '', name);
  if (standing === 'plugins') {
    return [titleOf(title, ''), el('p', '', t('architecture.block.plugins')), ...listenersOf(acts, block.listeners)];
  }
  if (standing === 'planned') {
    return [titleOf(title, t('architecture.picture.planned')), el('p', '', t('architecture.block.planned_long')), ...said, ...bothSides(acts, shown, block)];
  }
  if (at === null) {
    return [titleOf(title, ''), el('p', '', t(`architecture.block.${standing === 'several' ? 'several' : 'missing'}_long`)), ...said, documentButton(acts, shown.picture.page, block.docLine)];
  }
  const lane = shown.picture.lanes[block.lane]!;
  return [
    titleOf(title, kind === 'other' ? '' : t(`architecture.block.${kind}`, { n: lines })),
    el('div', 'function-row', placeLink(acts, at)),
    ...(acts.isEdited(at.file) ? [el('p', 'function-partly', t('architecture.edited.file'))] : []),
    ...(standing === 'elsewhere' ? [el('p', 'function-partly', t('architecture.block.elsewhere', { folder: lane.folder }))] : []),
    ...said,
    insideButton(acts, shown, name),
    ...membersOf(acts, block),
    ...bothSides(acts, shown, block),
    ownPicture(acts, `${at.file}::${name}`),
    documentButton(acts, shown.picture.page, block.docLine),
  ];
}

/** Whom it uses, and who uses it. */
function bothSides(acts: Acts, { picture: { connections } }: Shown, { name, outside }: Block): readonly HTMLElement[] {
  const { t } = acts.api.i18n;
  return [
    heading(t('architecture.block.uses')),
    ...neighbours(acts, connections.filter(({ from }) => from === name), 'to', outside.uses),
    heading(t('architecture.block.used_by')),
    ...neighbours(acts, connections.filter(({ to }) => to === name), 'from', outside.usedBy),
  ];
}

/** The way into the component; greyed where one is there already. */
function insideButton(acts: Acts, { inside }: Shown, name: string): HTMLElement {
  const { t } = acts.api.i18n;
  const node = button('btn', () => acts.show({ inside: name, chosen: null }), t('architecture.inside.show'));
  node.classList.add('function-own');
  setClosed(node, t('architecture.inside.go', { name }), inside === name ? t('architecture.inside.there') : null);
  return node;
}

/** The picture that *Find a component* draws: also who is not in this one. */
function ownPicture(acts: Acts, id: string): HTMLElement {
  const node = button('btn', () => acts.showComponent(id), acts.api.i18n.t('architecture.block.everybody'));
  node.classList.add('function-own');
  setClosed(node, acts.api.i18n.t('architecture.block.everybody_long'), null);
  return node;
}

function membersOf(acts: Acts, { kind, members, at }: Block): readonly HTMLElement[] {
  if (kind !== 'class' || at === null) {
    return [];
  }
  const methods = members.filter(({ isMethod, isHidden }) => isMethod && !isHidden);
  const rows = methods.map(({ name, shape, file, line }) => {
    const row = el('div', 'function-row', code(`${name}()`), placeLink(acts, { file: file ?? at.file, line }, true));
    row.title = shape;
    return row;
  });
  return [heading(acts.api.i18n.t('architecture.block.methods', { n: methods.length })), folded(acts, rows, MEMBERS_AT_FIRST)];
}

/** The connections on one side of a component, each a way to its own panel, and who is there and not in the picture. */
function neighbours(acts: Acts, connections: readonly Connection[], side: 'from' | 'to', outside: readonly Neighbour[]): readonly HTMLElement[] {
  const { t } = acts.api.i18n;
  const others = outside.map(({ id, name, at }) => {
    const go = button('function-place', () => acts.showComponent(id), name);
    go.title = t('architecture.block.everybody_of', { name });
    return el('div', 'function-row', go, placeLink(acts, at));
  });
  return [
    ...(connections.length === 0 ? [el('p', 'function-quiet', t(side === 'to' ? 'architecture.block.nothing' : 'architecture.block.nobody'))] : connections.map((connection) => connectionLink(acts, connection, connection[side]))),
    ...(others.length === 0 ? [] : [foldedUnder(acts, others, t('architecture.block.outside', { n: others.length }))]),
  ];
}

/** Everything about one connection: its two sides, and what else goes between them. */
function connectionOf(acts: Acts, { picture }: Shown, connection: Connection): readonly HTMLElement[] {
  const { t } = acts.api.i18n;
  const { from, to, label, member, reach, via, calls, target, sentence } = connection;
  const callers = calls.map(({ member: caller, at, oneOf }) =>
    el('div', 'function-row', code(caller === '' ? t('architecture.connection.top') : `${caller}()`), oneOf === 1 ? null : el('span', 'function-small', t('architecture.connection.one_of', { n: oneOf })), placeLink(acts, at)),
  );
  if (connection.mark === 'new') {
    return [titleOf(el('h2', 'is-code', label), t('architecture.picture.planned')), el('p', '', t('architecture.connection.planned', { from, to })), ...othersOf(acts, picture.connections, connection)];
  }
  const isOther = reach === 'registered';
  return [
    titleOf(el('h2', 'is-code', label), reachText(acts.api, connection)),
    ...(sentence === '' ? [] : [el('p', '', sentence)]),
    ...(via === '' ? [] : [el('p', 'function-quiet', t('architecture.way.via', { name: via }))]),
    heading(t('architecture.connection.from', { name: from })),
    folded(acts, callers, PLACES_AT_FIRST),
    heading(t('architecture.connection.to', { name: to })),
    ...(isOther ? listenersOf(acts, picture.blocks.flatMap(({ name, listeners }) => (name === to ? listeners.filter((one) => one.to === label) : []))) : []),
    ...(isOther || target === null ? [] : [el('div', 'function-row', code(member === to ? to : `${member}()`), placeLink(acts, target))]),
    ...(isOther ? [] : shapesOf(acts, connection)),
    ...othersOf(acts, picture.connections, connection),
    documentButton(acts, picture.page, connection.docLine),
  ];
}

function othersOf(acts: Acts, all: readonly Connection[], connection: Connection): readonly HTMLElement[] {
  const { from, to } = connection;
  const others = all.filter((other) => other.from === from && other.to === to && other !== connection);
  return others.length === 0 ? [] : [heading(acts.api.i18n.t('architecture.connection.others', { from, to })), ...others.map((other) => connectionLink(acts, other))];
}

const listenersOf = (acts: Acts, listeners: Block['listeners']): readonly HTMLElement[] =>
  [...new Set(listeners.map(({ to }) => to))].flatMap((to) => [
    el('p', 'function-type', to),
    ...listeners.filter((one) => one.to === to).map(({ name, at }) => el('div', 'function-row', el('span', '', name), placeLink(acts, at))),
  ]);
