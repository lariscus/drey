// i18n: catalog
import type { MessageKey } from '../../../../shared/i18n';
import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { I18nPipe, I18nService } from '../../i18n';
import { ConfirmDialogService } from '../../services/confirm-dialog.service';
import { OfferedPluginsService } from '../../services/offered-plugins.service';
import { PluginCatalogService } from '../../services/plugin-catalog.service';
import { SettingsService } from '../../services/settings.service';
import { SettingsCard, SettingsRow } from '../settings-card/settings-card';
import { SettingsPane } from '../settings-pane/settings-pane';
import type { OfferPress } from './offer-line';
import { PluginRowsService } from './plugin-rows.service';

/**
 * "All plugins" settings category: switch a plugin (ADR-0044) on or off. A disabled plugin is never discovered
 * again after a restart. Switching a plugin off
 * takes its UI away at once (req-606: every renderer contribution is
 * disposed); its main side, and switching a plugin on, apply on the next
 * app start, and the row says so until then. The switch says whether a
 * plugin is on; a mark appears only for what it cannot say: failed or incompatible, with the
 * host's reason in place of the description, and a plugin of the development folder.
 * While something of a switched-off plugin still runs, the line of its description says what, and why.
 * A plugin that did not come with Drey says its version, for it is updated on its own.
 *
 * The publisher's own plugins stand in a card of their own (ADR-0233): offered, or installed with their switch.
 *
 * Local plugin packages: "From file…" picks a .zip,
 * main validates + installs it under `<userData>/plugins/`, "Remove"
 * deletes a user-installed one. Both apply on the next start — the offer
 * to relaunch rides the shared in-renderer dialog.
 */
@Component({
  selector: 'app-settings-plugins',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, NgTemplateOutlet, SettingsCard, SettingsPane, SettingsRow],
  templateUrl: './settings-plugins.html',
})
export class SettingsPlugins {
  private readonly settings = inject(SettingsService);
  private readonly offers = inject(OfferedPluginsService);
  protected readonly rows = inject(PluginRowsService);
  private readonly catalog = inject(PluginCatalogService);
  private readonly dialogs = inject(ConfirmDialogService);
  private readonly i18n = inject(I18nService);

  /** A plugin of the card *From Lariscus* waits for a restart: the line stands at the top, above that card. */
  protected readonly restartAtTop = computed(() => this.rows.offered().some((row) => row.pending));

  /** A package was installed or removed, or a plugin switched (req-606): the next start applies it. */
  protected readonly restartBelow = computed(() => !this.restartAtTop() && (this.catalog.pluginChangePending() || this.rows.others().some((row) => row.pending)));

  /** Which sentence the restart line says: a package change, or only switched plugins. */
  protected readonly restartMessage = computed<MessageKey>(() =>
    this.catalog.pluginChangePending() || this.offers.view().plugins.some((plugin) => plugin.waits)
      ? 'settings.widgets.restart_pending'
      : 'settings.widgets.restart_toggle',
  );

  /** Guards against stacking native pick dialogs on a double click. */
  protected readonly installBusy = signal(false);

  constructor() {
    void this.catalog.lookInService();
    void this.catalog.lookForChanges();
    this.offers.look();
  }

  protected onOffer(id: string, act: OfferPress['act']): void {
    if (act === 'cancel') {
      this.offers.cancel();
    } else {
      this.offers.install(id);
    }
  }

  protected onPluginToggle(id: string, enabled: boolean, offByDefault = false): void {
    this.settings.setPluginEnabled(id, enabled, offByDefault);
    if (!enabled) {
      // ADR-0044 keeps restart to apply for the main side; the plugin's UI leaves now (req-606).
      void this.catalog.stopPlugin(id);
      void this.catalog.lookInService();
    }
  }

  protected async onInstallFromFile(): Promise<void> {
    if (this.installBusy()) {
      return;
    }
    this.installBusy.set(true);
    try {
      const result = await this.catalog.installPluginFromFile();
      if (result === null) {
        return; // pick cancelled
      }
      if (result.status === 'error') {
        await this.dialogs.message({
          title: this.i18n.t('settings.widgets.install_title'),
          message: result.message,
        });
        return;
      }
      await this.offerRestart(
        this.i18n.t(result.upgraded ? 'settings.widgets.updated' : 'settings.widgets.installed', {
          name: result.pluginName,
        }),
      );
    } finally {
      this.installBusy.set(false);
    }
  }

  protected async onRemovePlugin(id: string, name: string): Promise<void> {
    const confirmed = await this.dialogs.confirm({
      title: this.i18n.t('settings.widgets.remove_title'),
      message: this.i18n.t('settings.widgets.remove_message', { name }),
      confirmLabel: this.i18n.t('settings.widgets.remove'),
      danger: true,
    });
    if (!confirmed) {
      return;
    }
    const result = await this.catalog.removePlugin(id);
    if (result.status === 'error') {
      await this.dialogs.message({
        title: this.i18n.t('settings.widgets.remove_title'),
        message: result.message,
      });
      return;
    }
    void this.offers.refresh();
    await this.offerRestart(this.i18n.t('settings.widgets.removed', { name }));
  }

  protected restartNow(): void {
    this.catalog.relaunchApp();
  }

  private async offerRestart(message: string): Promise<void> {
    const restart = await this.dialogs.confirm({
      title: this.i18n.t('settings.widgets.restart_title'),
      message,
      confirmLabel: this.i18n.t('settings.widgets.restart_now'),
      cancelLabel: this.i18n.t('settings.widgets.later'),
    });
    if (restart) {
      this.restartNow();
    }
  }
}
