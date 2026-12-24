import type { MessageKey } from '../../../../shared/i18n';
import type { DivideReason } from './pager.service';

/** What the menus and the palette say beside a greyed *Divide right* or *Divide down*. */
export const DIVIDE_REASONS: Readonly<Record<DivideReason, MessageKey>> = {
  'one-tab': 'pager.divide_one_tab',
  'no-room': 'pager.divide_no_room',
  docked: 'pager.divide_docked',
};
