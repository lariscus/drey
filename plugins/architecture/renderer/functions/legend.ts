import { el } from '../dom';
import { drawnPairs, type Acts, type Shown } from './shown';

/** What the picture means and what it leaves out. */
export function drawLegend({ api }: Acts, shown: Shown): HTMLElement {
  const { t } = api.i18n;
  const { leftOut, way, pairs } = shown.picture;
  const line = (name: string, text: string): HTMLElement => el('div', '', el('dt', '', name), ' ', el('dd', '', text));
  const isAll = drawnPairs(shown).length === pairs.length;
  return el(
    'dl',
    'function-legend',
    line(t('architecture.legend.ipc'), t('architecture.legend.ipc_text')),
    line(t('architecture.legend.handed'), t('architecture.legend.handed_text')),
    leftOut.length === 0 ? null : line(t('architecture.legend.left_out'), t('architecture.legend.left_out_text', { names: leftOut.slice(0, 2).join(', ') })),
    way.length === 0 ? null : line(t('architecture.legend.order'), t('architecture.legend.order_text')),
    line(t('architecture.legend.shown'), t(isAll ? 'architecture.legend.shown_all' : 'architecture.legend.shown_way')),
  );
}
