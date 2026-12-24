// i18n: catalog
import type { DreyPluginApi, StatusItemHandle } from '../../../shared/plugin-api/renderer';

/**
 * The status bar while a terminal has focus: profile · folder,
 * and the grid in columns × rows. Both items are empty, and so hidden, otherwise.
 */
export class PanelStatus {
  private readonly where: StatusItemHandle;
  private readonly size: StatusItemHandle;

  constructor(private readonly api: DreyPluginApi) {
    this.where = api.ui.createStatusItem({ text: '', priority: 20 });
    this.size = api.ui.createStatusItem({ text: '', priority: 19 });
  }

  show(pane: { profileName: string; cwd: string } | null, size: { cols: number; rows: number } | null): void {
    this.where.update({ text: pane === null ? '' : this.api.i18n.t('terminal.status.where', { profile: pane.profileName, folder: pane.cwd }) });
    this.size.update({ text: size === null ? '' : this.api.i18n.t('terminal.status.size', { cols: size.cols, rows: size.rows }) });
  }
}
