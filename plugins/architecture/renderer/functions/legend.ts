import { el } from '../dom';
import { drawnPairs, type Shown } from '../../shared/functions/shown';
import type { Acts } from './shown';

export const legendLine = (name: string, text: string): HTMLElement => el('div', '', el('dt', '', name), ' ', el('dd', '', text));

/** What the picture means and what it leaves out. `elsewhere`: what a change names and this picture does not show. */
export function drawLegend({ api }: Acts, shown: Shown, elsewhere: readonly string[]): HTMLElement {
  const { t } = api.i18n;
  const { leftOut, way, pairs, sideWays } = shown.picture;
  if (shown.inside !== null) {
    return el('dl', 'function-legend', legendLine(t('architecture.inside.order'), t('architecture.inside.order_text')), legendLine(t('architecture.inside.sentences'), t('architecture.inside.sentences_text')));
  }
  const line = legendLine;
  const n = pairs.length - drawnPairs(shown).length;
  const key = n === 0 ? 'shown_all' : shown.sides || sideWays.length === 0 ? 'shown_way' : 'shown_main';
  return el(
    'dl',
    'function-legend',
    line(t('architecture.legend.ipc'), t('architecture.legend.ipc_text')),
    line(t('architecture.legend.handed'), t('architecture.legend.handed_text')),
    leftOut.length === 0 ? null : line(t('architecture.legend.left_out'), t('architecture.legend.left_out_text', { names: leftOut.slice(0, 2).join(', ') })),
    way.length === 0 ? null : line(t('architecture.legend.order'), t('architecture.legend.order_text')),
    elsewhere.length === 0 ? null : line(t('architecture.legend.elsewhere'), elsewhere.join(', ')),
    line(t('architecture.legend.shown'), t(`architecture.legend.${key}`)),
  );
}
