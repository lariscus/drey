// i18n: catalog
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { TERMINAL_SETTINGS } from '../shared/settings-keys';

/** What the ask needs of a pane: its shell while that runs. */
export interface ClosingPane {
  readonly liveSession: string | null;
}

/**
 * The ask before a tab, a pane or *Kill terminal* ends a running program
 * (req-601c): asked only while the setting is on and one of
 * the panes has something running that ends with it (the `closing` invoke:
 * windows opened from the shell too, which the 1.5 s poll does not see). True when closing may go on.
 */
export async function askBeforeClosing(api: DreyPluginApi, panes: readonly ClosingPane[]): Promise<boolean> {
  if ((await api.settings.get<boolean>(TERMINAL_SETTINGS.confirmClose)) === false) {
    return true;
  }
  const sessionIds = panes.flatMap(({ liveSession }) => liveSession ?? []);
  const running = sessionIds.length === 0 ? 0 : ((await api.backend.invoke('closing', { sessionIds }).catch(() => sessionIds.length)) as number);
  if (running === 0) {
    return true;
  }
  return api.ui.confirm({
    title: api.i18n.t('terminal.confirm.close_title'),
    message: api.i18n.t('terminal.confirm.close_running', { n: running }),
    confirmLabel: api.i18n.t('terminal.confirm.close'),
    danger: true,
  });
}
