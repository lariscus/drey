// i18n: catalog
import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { AboutService } from '../../services/about.service';
import { PluginLicencesService } from '../../services/plugin-licences.service';
import { ThemeService } from '../../services/theme.service';
import { State } from '../../states';
import { I18nPipe } from '../../i18n';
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

  ngOnInit(): void {
    void this.about.load();
    void this.pluginLicences.load();
  }
}
