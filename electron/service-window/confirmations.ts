/**
 * The questions the service window asks natively (req-165): board 8a's
 * "Quit service asks while runs live", from the catalog, and what a part has
 * asked before an entry of its menu is done, in the part's words.
 */
import { dialog, type BrowserWindow } from 'electron';
import { i18n } from '../../shared/i18n';
import type { ServiceMenuEntry } from '../../shared/plugin-api/service-view';

export class Confirmations {
  constructor(private readonly parent: () => BrowserWindow | null) {}

  private async ask(message: string, detail: string | undefined, confirm: string): Promise<boolean> {
    const options = {
      type: 'warning' as const,
      title: i18n.t('service_tray.window_title'),
      message,
      ...(detail === undefined ? {} : { detail }),
      buttons: [confirm, i18n.t('service_tray.cancel')],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    };
    const parent = this.parent();
    const reply = parent === null ? await dialog.showMessageBox(options) : await dialog.showMessageBox(parent, options);
    return reply.response === 0;
  }

  /** True when the service may quit: nothing lives, or the owner said so. */
  quitService(liveRuns: number): Promise<boolean> {
    if (liveRuns === 0) {
      return Promise.resolve(true);
    }
    return this.ask(i18n.t('service_tray.quit.message', { count: liveRuns }), i18n.t('service_tray.quit.detail'), i18n.t('service_tray.quit'));
  }

  /** Says that what the owner chose was not done, and why. */
  async refused(reason: string): Promise<void> {
    const options = { type: 'warning' as const, title: i18n.t('service_tray.window_title'), message: i18n.t('service_tray.refused'), detail: reason, noLink: true };
    const parent = this.parent();
    await (parent === null ? dialog.showMessageBox(options) : dialog.showMessageBox(parent, options));
  }

  entry({ message, button }: NonNullable<ServiceMenuEntry['confirm']>): Promise<boolean> {
    return this.ask(message, undefined, button);
  }
}
