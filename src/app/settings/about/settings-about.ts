// i18n: catalog
import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject } from '@angular/core';
import type { MessageKey } from '../../../../shared/i18n';
import { AboutService } from '../../services/about.service';
import { PluginLicencesService } from '../../services/plugin-licences.service';
import { ThemeService } from '../../services/theme.service';
import { State } from '../../states';
import { I18nPipe, I18nService } from '../../i18n';
import { SettingsCard, SettingsRow } from '../settings-card/settings-card';
import { SettingsPane } from '../settings-pane/settings-pane';
import { SettingsUpdates } from '../updates/settings-updates';
import { SettingsBuilds } from './settings-builds';

/**
 * "About" settings category: the running app / Electron / Chromium / Node
 * versions (from the `app:get-info` IPC) and the list of bundled
 * open-source dependencies with their licenses (from `assets/licenses.json`).
 *
 * Read-only -- it never touches `SettingsService.draft`.
 */
@Component({
  selector: 'app-settings-about',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, NgTemplateOutlet, SettingsBuilds, SettingsCard, SettingsPane, SettingsRow, SettingsUpdates, State],
  templateUrl: './settings-about.html',
  styleUrls: ['./settings-about.css'],
})
export class SettingsAbout implements OnInit {
  protected readonly about = inject(AboutService);
  protected readonly theme = inject(ThemeService);
  protected readonly pluginLicences = inject(PluginLicencesService);

  private readonly t = inject(I18nService).facade.t;

  /** What runs, line by line; a line without a value is left out. */
  protected readonly facts = computed(() => {
    const info = this.about.appInfo();
    const build = this.about.buildInfo();
    const rows: readonly (readonly [MessageKey, string | null | undefined])[] = [
      ['settings.about.name', 'drey'], // i18n-ignore: the name of the program
      ['settings.about.app_version', info?.appVersion],
      ['settings.about.build', build && `${build.buildNumber} · ${build.commit}`],
      ['settings.about.branch', build?.branch],
      ['settings.about.checkout', build?.checkoutPath],
      ['settings.about.copyright', this.t('settings.about.copyright_value')],
      ['settings.about.electron', info?.electronVersion],
      ['settings.about.chromium', info?.chromeVersion],
      ['settings.about.node', info?.nodeVersion],
      ['settings.about.platform', info?.platform],
    ];
    return rows.flatMap(([label, value]) => (value ? [{ label: this.t(label), value }] : []));
  });

  ngOnInit(): void {
    void this.about.load();
    void this.pluginLicences.load();
  }
}
