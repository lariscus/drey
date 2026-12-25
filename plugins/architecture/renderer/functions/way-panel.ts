import { letterOf, markOf, type WayStep } from '../../shared/functions/function-picture';
import { button, el } from '../dom';
import { code, heading, placeLink } from './panel-parts';
import type { Shown } from '../../shared/functions/shown';
import { drawCalls } from './calls-list';
import type { Acts } from './shown';

/** *The way, step by step*: the main way, and the side ways that open one at a time. */
export function drawWay(acts: Acts, shown: Shown): readonly HTMLElement[] {
  const { t } = acts.api.i18n;
  const { way, sideWays } = shown.picture;
  return [
    ...(way.length === 0 ? [el('p', 'function-quiet', t('architecture.way_list.none'))] : [heading(t('architecture.way_list.title')), listOf(acts, shown, null, way)]),
    ...(sideWays.length === 0 ? [] : [heading(t('architecture.way_list.sides')), ...sideWays.map((_, index) => sideWayOf(acts, shown, index))]),
    ...drawCalls(acts, shown),
  ];
}

function sideWayOf(acts: Acts, shown: Shown, index: number): HTMLElement {
  const { t } = acts.api.i18n;
  const { name, steps } = shown.picture.sideWays[index]!;
  const isOpen = shown.sideWay === index;
  const n = steps.filter(({ proof }) => proof === 'open').length;
  // A step of the side way that closes cannot stay picked.
  const chosen = shown.chosen?.kind === 'step' && shown.chosen.sideWay !== null ? null : shown.chosen;
  const head = button(
    'function-link',
    () => acts.show({ sideWay: isOpen ? null : index, chosen }),
    el('span', 'function-number', letterOf(index)),
    el('span', 'function-side-name', name),
    !isOpen && n > 0 ? el('span', 'function-missing', t('architecture.way_list.open_some', { n })) : null,
    acts.api.ui.icon(isOpen ? 'chevron-down' : 'chevron-right', 16),
  );
  head.classList.add('is-side-way');
  head.setAttribute('aria-expanded', String(isOpen));
  head.dataset['architectureKey'] = `side-way|${index}`;
  return el('div', '', head, isOpen ? listOf(acts, shown, index, steps) : null);
}

const listOf = (acts: Acts, shown: Shown, sideWay: number | null, steps: readonly WayStep[]): HTMLElement =>
  el('ol', 'function-steps', ...steps.map((step, at) => stepOf(acts, shown, step, { sideWay, at })));

function stepOf(acts: Acts, { chosen }: Shown, step: WayStep, place: { readonly sideWay: number | null; readonly at: number }): HTMLElement {
  const mark = markOf(place.sideWay, place.at);
  const isChosen = chosen?.kind === 'step' && chosen.sideWay === place.sideWay && chosen.at === place.at;
  const does = button('function-link', () => acts.show({ chosen: isChosen ? null : { kind: 'step', ...place } }), step.does);
  does.setAttribute('aria-pressed', String(isChosen));
  does.dataset['architectureKey'] = `step|${mark}`;
  const node = el('li', 'function-step', el('span', 'function-number', mark), el('div', 'function-step-text', does, whereOf(acts, step), whyOf(acts, step)));
  node.classList.toggle('is-chosen', isChosen);
  node.classList.toggle('is-open', step.proof === 'open');
  return node;
}

/** The small line under a step: which components, by what, and where that stands in the code. */
function whereOf(acts: Acts, { from, to, name, connection, at }: WayStep): HTMLElement {
  const { t } = acts.api.i18n;
  const who = to === null ? from : t('architecture.way_list.between', { from, to });
  const what = to === null ? `${name}()` : name;
  if (at === null) {
    return el('div', 'function-step-where', el('span', 'function-gone', `${who}: ${what}`));
  }
  const how = connection === null ? code(what) : button('function-place', () => acts.show({ chosen: { kind: 'connection', id: connection } }), what);
  if (connection !== null) {
    how.title = t('architecture.way_list.details');
  }
  return el('div', 'function-step-where', `${who}: `, el('span', 'function-step-place', how, ' ', placeLink(acts, at, true)));
}

/** What the code does not say to a step; nothing where it is proven. */
function whyOf(acts: Acts, { proof, why, other, from, to }: WayStep): HTMLElement | null {
  if (why === null) {
    return null;
  }
  const { t } = acts.api.i18n;
  const key = other === '' && (why === 'other_member' || why === 'asks_only') ? (`${why}_none` as const) : why;
  return el('div', 'function-step-why', el('strong', proof === 'open' ? 'function-missing' : 'function-partly', t(`architecture.proof.${proof === 'open' ? 'open' : 'partly'}`)), ' ', t(`architecture.why.${key}`, { other, from, to: to ?? '' }));
}
