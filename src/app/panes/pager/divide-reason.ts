import type { MessageKey } from '../../../../shared/i18n';
import type { AreaSide } from '../pane-areas';
import type { DivideReason } from './pager.service';

/** What the menus and the palette say beside a greyed row that divides an area or moves a tab out of it. */
export const DIVIDE_REASONS: Readonly<Record<DivideReason, MessageKey>> = {
  'one-tab': 'pager.divide_one_tab',
  'no-room': 'pager.divide_no_room',
  docked: 'pager.divide_docked',
};

/** The commands that move a tab to the area at a side of its own. */
export const TAB_MOVES: readonly { readonly to: AreaSide; readonly label: MessageKey; readonly command: string; readonly chord: string }[] = [
  { to: 'left', label: 'pager.move_left', command: 'pager.moveLeft', chord: 'Mod+Alt+Shift+ArrowLeft' },
  { to: 'right', label: 'pager.move_right', command: 'pager.moveRight', chord: 'Mod+Alt+Shift+ArrowRight' },
  { to: 'up', label: 'pager.move_up', command: 'pager.moveUp', chord: 'Mod+Alt+Shift+ArrowUp' },
  { to: 'down', label: 'pager.move_down', command: 'pager.moveDown', chord: 'Mod+Alt+Shift+ArrowDown' },
];
