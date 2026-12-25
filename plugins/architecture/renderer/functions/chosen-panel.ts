import type { Block, Connection } from '../../shared/functions/function-picture';
import { button, el, setClosed } from '../dom';
import { code, folded, heading, placeLink } from './panel-parts';
import { reachText, type Acts, type Shown } from './shown';

const MEMBERS_AT_FIRST = 8;
const PLACES_AT_FIRST = 6;

/** What is picked in the picture, in place of the way; null = the way stays, with the step that is picked. */
export function drawChosen(acts: Acts, shown: Shown): readonly HTMLElement[] | null {
  const { chosen, picture } = shown;
  const block = chosen?.kind === 'block' ? picture.blocks.find(({ name }) => name === chosen.name) : undefined;
  const connection = chosen?.kind === 'connection' ? picture.connections.find(({ id }) => id === chosen.id) : undefined;
  const drawn = block !== undefined ? blockOf(acts, shown, block) : connection !== undefined ? connectionOf(acts, shown, connection) : null;
  if (drawn === null) {
    return null;
  }
  const back = button('function-link', () => acts.show({ chosen: null }), acts.api.ui.icon('arrow-left', 16), acts.api.i18n.t('architecture.way_list.title'));
  back.classList.add('is-back');
  back.dataset['architectureKey'] = 'back';
  return [back, ...drawn];
}

const titleOf = (name: HTMLElement, note: string): HTMLElement => el('div', 'function-title', name, el('span', 'function-quiet', note));

/** Everything about one component: where it stands, what it decides, its methods, and who is on its two sides. */
function blockOf(acts: Acts, shown: Shown, block: Block): readonly HTMLElement[] {
  const { t } = acts.api.i18n;
  const { name, standing, at, kind, lines, decides, doesNotDecide } = block;
  const said = [...(decides === '' ? [] : [heading(t('architecture.details.decides')), el('p', '', decides)]), ...(doesNotDecide === '' ? [] : [heading(t('architecture.details.not_decides')), el('p', '', doesNotDecide)])];
  const title = el('h2', '', name);
  if (standing === 'plugins') {
    return [titleOf(title, ''), el('p', '', t('architecture.block.plugins')), ...listenersOf(acts, block.listeners)];
  }
  if (at === null) {
    return [titleOf(title, ''), el('p', '', t(`architecture.block.${standing === 'several' ? 'several' : 'missing'}_long`)), ...said];
  }
  const lane = shown.picture.lanes[block.lane]!;
  return [
    titleOf(title, kind === 'other' ? '' : t(`architecture.block.${kind}`, { n: lines })),
    el('div', 'function-row', placeLink(acts, at)),
    ...(acts.isEdited(at.file) ? [el('p', 'function-partly', t('architecture.edited.file'))] : []),
    ...(standing === 'elsewhere' ? [el('p', 'function-partly', t('architecture.block.elsewhere', { folder: lane.folder }))] : []),
    ...said,
    ownPicture(acts, `${at.file}::${name}`),
    ...membersOf(acts, block),
    heading(t('architecture.block.uses')),
    ...neighbours(acts, shown.picture.connections.filter(({ from }) => from === name), 'to'),
    heading(t('architecture.block.used_by')),
    ...neighbours(acts, shown.picture.connections.filter(({ to }) => to === name), 'from'),
  ];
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
  const rows = members.map(({ name, shape, line }) => {
    const row = el('div', 'function-row', code(shape.includes('=>') || shape.startsWith('(') ? `${name}()` : name), placeLink(acts, { file: at.file, line }, true));
    row.title = shape;
    return row;
  });
  return [heading(acts.api.i18n.t('architecture.block.methods', { n: members.length })), folded(acts, rows, MEMBERS_AT_FIRST)];
}

/** The connections on one side of a component, each a way to its own panel. */
function neighbours(acts: Acts, connections: readonly Connection[], side: 'from' | 'to'): readonly HTMLElement[] {
  if (connections.length === 0) {
    return [el('p', 'function-quiet', acts.api.i18n.t(side === 'to' ? 'architecture.block.nothing' : 'architecture.block.nobody'))];
  }
  return connections.map((connection) => connectionLink(acts, connection, connection[side]));
}

function connectionLink(acts: Acts, connection: Connection, name = ''): HTMLElement {
  const label = connection.label === name ? null : code(connection.label);
  return button('function-link', () => acts.show({ chosen: { kind: 'connection', id: connection.id } }), name, name === '' || label === null ? null : ' ', label, ' ', el('span', 'function-small', reachText(acts.api, connection)));
}

/** Everything about one connection: its two sides, and what else goes between them. */
function connectionOf(acts: Acts, { picture }: Shown, connection: Connection): readonly HTMLElement[] {
  const { t } = acts.api.i18n;
  const { from, to, label, member, reach, via, calls, target, shape, sentence } = connection;
  const others = picture.connections.filter((other) => other.from === from && other.to === to && other !== connection);
  const callers = calls.map(({ member: caller, at, oneOf }) =>
    el('div', 'function-row', code(caller === '' ? t('architecture.connection.top') : `${caller}()`), oneOf === 1 ? null : el('span', 'function-small', t('architecture.connection.one_of', { n: oneOf })), placeLink(acts, at)),
  );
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
    ...(shape === '' || isOther ? [] : [el('p', 'function-type', shape)]),
    ...(others.length === 0 ? [] : [heading(t('architecture.connection.others', { from, to })), ...others.map((other) => connectionLink(acts, other))]),
  ];
}

const listenersOf = (acts: Acts, listeners: Block['listeners']): readonly HTMLElement[] =>
  [...new Set(listeners.map(({ to }) => to))].flatMap((to) => [
    el('p', 'function-type', to),
    ...listeners.filter((one) => one.to === to).map(({ name, at }) => el('div', 'function-row', el('span', '', name), placeLink(acts, at))),
  ]);
