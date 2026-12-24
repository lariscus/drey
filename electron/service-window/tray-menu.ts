/**
 * The tray menu of board 8a (req-165): `Drey Service · <state>` (req-276), Open Drey
 * Service…, Open Drey, what the parts put in, a divider, Start with
 * Windows ✓, Quit service. Pure: the template from the state, the shell's own strings
 * through the catalog, those of a part as it says them.
 */
import type { MenuItemConstructorOptions, NativeImage } from 'electron';
import type { ServiceMenuChoice, ServiceMenuEntry } from '../../shared/plugin-api/service-view';
import type { PartMenuEntry } from './part-looks';
import type { TrayStatus } from './tray-status';

export interface TrayState {
  /** The service answered: its entries are on. */
  readonly running: boolean;
  /** The dot's word (req-276), also the header's. */
  readonly status: TrayStatus;
  readonly parts: readonly PartMenuEntry[];
  readonly liveRuns: number;
  readonly autostart: boolean;
}

export interface TrayActions {
  openWindow(): void;
  openDrey(): void;
  /** An entry of a part, or one of its choices. */
  choose(part: string, id: ServiceMenuChoice['id'], confirm: ServiceMenuEntry['confirm']): void;
  setAutostart(on: boolean): void;
  quit(): void;
}

export type Translate = (key: string, params?: Record<string, string | number>) => string;

function partItem({ part, entry }: PartMenuEntry, running: boolean, actions: TrayActions): MenuItemConstructorOptions {
  const { id, label, enabled, choices, confirm } = entry;
  return {
    label,
    enabled: running && enabled,
    ...(choices === undefined
      ? { click: () => actions.choose(part, id, confirm) }
      : { submenu: choices.map((choice) => ({ label: choice.label, type: 'radio' as const, checked: choice.checked, click: () => actions.choose(part, choice.id, confirm) })) }),
  };
}

export function trayMenuTemplate(state: TrayState, actions: TrayActions, t: Translate, headerIcon?: NativeImage): MenuItemConstructorOptions[] {
  return [
    {
      label: t(`service_tray.header.${state.status}`),
      enabled: false,
      ...(headerIcon === undefined ? {} : { icon: headerIcon }),
    },
    { label: t('service_tray.open_window'), click: () => actions.openWindow() },
    { label: t('service_tray.open_drey'), click: () => actions.openDrey() },
    ...state.parts.map((one) => partItem(one, state.running, actions)),
    { type: 'separator' },
    {
      label: t('service_tray.start_with_windows'),
      type: 'checkbox',
      checked: state.autostart,
      enabled: state.running,
      click: () => actions.setAutostart(!state.autostart),
    },
    { label: t('service_tray.quit'), enabled: state.running, click: () => actions.quit() },
  ];
}
