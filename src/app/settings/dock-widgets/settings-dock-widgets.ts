// i18n: catalog
import { NgComponentOutlet } from '@angular/common';
import type { MessageKey } from '../../../../shared/i18n';
import type { PluginInService } from '../../../../shared/ipc-api';
import { pluginEnabled, type PluginDescriptorForRenderer } from '../../../../shared/plugin-api/renderer';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { WidgetRegistryService } from '../../dock';
import { I18nPipe, I18nService } from '../../i18n';
import { WIDGET_CAPABILITY_LABELS } from '../../widgets';
import { ConfirmDialogService } from '../../services/confirm-dialog.service';
import { PluginCatalogService } from '../../services/plugin-catalog.service';
import { SettingsService } from '../../services/settings.service';
import { SettingsCard, SettingsRow } from '../settings-card/settings-card';
import { SettingsCategoryRegistry } from '../settings-registry.service';
import { SettingsPane } from '../settings-pane/settings-pane';

/**
 * "Panels and plugins" settings category: switch a dock panel (ADR-0034) or a
 * whole plugin (ADR-0044) off. A disabled panel leaves every dock *and* the
 * View menu; a disabled plugin is never discovered again after a restart.
 * The dock reconciles as soon as the toggle is saved. Switching a plugin off
 * takes its UI away at once (req-606: every renderer contribution is
 * disposed); its main side, and switching a plugin on, apply on the next
 * app start, and the row says so until then. The switch says whether a
 * plugin is on; a mark appears only for what it cannot say: failed or incompatible, with the
 * host's reason in place of the description, and a plugin of the development folder.
 * While something of a switched-off plugin still runs, the line of its description says what, and why.
 * A plugin that did not come with Drey says its version, for it is updated on its own.
 *
 * Local plugin packages: "Install from file…" picks a .zip,
 * main validates + installs it under `<userData>/plugins/`, "Remove"
 * deletes a user-installed one. Both apply on the next start — the offer
 * to relaunch rides the shared in-renderer dialog.
 *
 * After the two cards come the small plugins' own sections (SDK 1.87
 * `placement: 'plugins'`), each drawn by the plugin settings host in
 * `section` mode.
 */
/** The states the switch cannot show, and the catalog key of their mark. */
const PROBLEM_LABELS: Partial<Record<PluginDescriptorForRenderer['status'], MessageKey>> = {
  failed: 'settings.widgets.status.failed',
  incompatible: 'settings.widgets.status.incompatible',
};

/** The catalog key of the mark on a plugin of the development folder. */
const DEVELOPMENT_LABELS: Readonly<Record<'adds' | 'replaces', MessageKey>> = {
  adds: 'settings.widgets.development',
  replaces: 'settings.widgets.development_replaces',
};

/** Why the part of a switched-off plugin goes on in Drey Service. */
const GOES_ON: Readonly<Record<Exclude<PluginInService['state'], 'runs'>, MessageKey>> = {
  used: 'settings.widgets.runs.used',
  kept: 'settings.widgets.runs.kept',
  left: 'settings.widgets.runs.left',
};

@Component({
  selector: 'app-settings-dock-widgets',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, NgComponentOutlet, SettingsCard, SettingsPane, SettingsRow],
  templateUrl: './settings-dock-widgets.html',
})
export class SettingsDockWidgets {
  protected readonly settings = inject(SettingsService);
  private readonly widgets = inject(WidgetRegistryService);
  private readonly catalog = inject(PluginCatalogService);
  private readonly dialogs = inject(ConfirmDialogService);
  private readonly i18n = inject(I18nService);

  /** The small plugins' sections, drawn after the two cards. */
  protected readonly pluginCards = inject(SettingsCategoryRegistry).pluginCards;

  /** Every registered widget, with its resolved enabled state + capability labels. */
  protected readonly rows = computed(() => {
    const disabled = this.settings.widgetsDisabledDraft();
    return this.widgets.widgets().map((w) => ({
      id: w.id,
      title: w.title,
      removable: w.removable,
      enabled: !disabled.has(w.id),
      capabilities: w.capabilities.map((c) => WIDGET_CAPABILITY_LABELS[c]).join(' · '),
    }));
  });

  /** Every discovered plugin, with its live status + draft enable state. */
  protected readonly pluginRows = computed(() => {
    const disabled = this.settings.pluginsDisabledDraft();
    const enabled = this.settings.pluginsEnabledDraft();
    const inService = new Map(this.catalog.inService().map((one) => [one.pluginId, one]));
    return this.catalog.plugins().map((p) => {
      const on = pluginEnabled(p.manifest, { disabled: [...disabled], enabled: [...enabled] });
      return {
        id: p.id,
        name: p.name,
        description: p.description ?? '',
        stillRuns: on ? '' : this.stillRuns(p, inService.get(p.id)),
        // The line of a plugin that is off is there before Drey knows what to say in it.
        keepsLine: !on && p.manifest.main !== undefined,
        // What is not installed cannot be removed: a shipped plugin, and one of the development folder.
        removable: !p.builtin && p.development === undefined,
        version: p.builtin ? '' : this.versionOf(p.version, p.manifest.build?.commit),
        developmentFolder: p.development?.folder,
        developmentLabel: DEVELOPMENT_LABELS[p.development?.replacesBuiltin === true ? 'replaces' : 'adds'],
        status: p.status,
        error: p.error ?? '',
        problem: PROBLEM_LABELS[p.status],
        offByDefault: p.manifest.defaultEnabled === false,
        enabled: on,
        // req-606: the switch says what the next start does; until then the row says so.
        pending: this.catalog.needsRestart(p.id, on),
      };
    });
  });

  /** A package was installed or removed, or a plugin switched (req-606) — the next start applies it. */
  protected readonly restartPending = computed(
    () => this.catalog.pluginChangePending() || this.pluginRows().some((row) => row.pending),
  );

  /** Which sentence the restart callout says: a package change, or only switched plugins. */
  protected readonly restartMessage = computed<MessageKey>(() =>
    this.catalog.pluginChangePending()
      ? 'settings.widgets.restart_pending'
      : 'settings.widgets.restart_toggle',
  );

  /** Guards against stacking native pick dialogs on a double click. */
  protected readonly installBusy = signal(false);

  /** The version of a plugin that did not come with Drey, with the commit its package was built from when it says one. */
  private versionOf(version: string, commit: string | undefined): string {
    return commit === undefined ? version : this.i18n.t('settings.widgets.version_build', { version, commit });
  }

  constructor() {
    void this.catalog.lookInService();
    void this.catalog.lookForChanges();
  }

  /** What of a switched-off plugin still runs; empty when nothing does. */
  private stillRuns(plugin: PluginDescriptorForRenderer, part: PluginInService | undefined): string {
    if (part !== undefined && part.state !== 'runs') {
      return this.i18n.t(GOES_ON[part.state]);
    }
    if (plugin.status !== 'active' || plugin.manifest.main === undefined) {
      return '';
    }
    if (part === undefined) {
      return this.i18n.t('settings.widgets.runs.drey');
    }
    const work = part.words ?? (part.work > 0 ? this.i18n.t('service_quit.message', { count: part.work }) : '');
    return work === '' ? this.i18n.t('settings.widgets.runs.service') : this.i18n.t('settings.widgets.runs.service_work', { work });
  }

  protected onToggle(id: string, enabled: boolean): void {
    this.settings.setWidgetEnabled(id, enabled);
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
