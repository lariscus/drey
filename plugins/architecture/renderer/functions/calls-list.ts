import { allCallsOf, type CallRow } from '../../shared/functions/all-calls';
import type { Shown } from '../../shared/functions/shown';
import { button, el } from '../dom';
import { code, foldedUnder, placeLink } from './panel-parts';
import type { Acts } from './shown';

const INDENT = 10;
const DEEPEST = 6;

/** *All calls, as they stand in the code*: closed at first, under the way a person wrote. */
export function drawCalls(acts: Acts, { picture, calls: isOpen }: Shown): readonly HTMLElement[] {
  const all = allCallsOf(picture);
  if (all === null) {
    return [];
  }
  const { t } = acts.api.i18n;
  const head = button('function-link', () => acts.show({ calls: !isOpen }), el('span', 'function-side-name', t('architecture.calls.title')), acts.api.ui.icon(isOpen ? 'chevron-down' : 'chevron-right', 16));
  head.classList.add('is-side-way');
  head.classList.add('is-calls');
  head.setAttribute('aria-expanded', String(isOpen));
  head.dataset['architectureKey'] = 'calls';
  if (!isOpen) {
    return [head];
  }
  const { block, member, at } = all.start;
  const again = all.rows.filter(({ kind }) => kind === 'again');
  return [
    head,
    el('p', 'function-quiet', t('architecture.calls.what')),
    el('div', 'function-row', code(`${block}.${member}()`), placeLink(acts, at, true)),
    ...all.rows.filter(({ kind }) => kind !== 'again').map((row) => rowOf(acts, row)),
    ...(again.length === 0 ? [] : [foldedUnder(acts, again.map((row) => rowOf(acts, { ...row, depth: 0 })), t('architecture.calls.again', { n: again.length }))]),
  ];
}

function rowOf(acts: Acts, { connection, at, depth }: CallRow): HTMLElement {
  const { t } = acts.api.i18n;
  if (connection === null) {
    return el('p', 'function-quiet', t('architecture.calls.cut'));
  }
  const { id, label, from, to } = connection;
  const link = button('function-link', () => acts.show({ chosen: { kind: 'connection', id } }), code(label), ' ', el('span', 'function-small', t('architecture.way_list.between', { from, to })));
  const row = el('div', 'function-row', link, placeLink(acts, at, true));
  row.style.paddingLeft = `${Math.min(DEEPEST, depth) * INDENT}px`;
  return row;
}
