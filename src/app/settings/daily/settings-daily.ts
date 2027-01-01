// i18n: catalog
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { I18nPipe, I18nService } from '../../i18n';
import { EntryTemplateService } from '../../services/entry-template.service';
import { WorkspaceService } from '../../workspace';
import { SettingsService } from '../../services/settings.service';
import { SettingsCard, type SettingsRowData } from '../settings-card/settings-card';
import { SettingsPane } from '../settings-pane/settings-pane';

/**
 * "Daily notes" settings category: whether the app opens today's daily
 * note on startup, the vault folder the notes live in, and the entry
 * block — the file `<templates>/entry.md` (req-527), opened as a tab.
 *
 * The startup note opens as an unsaved draft tab -- nothing is written
 * until the user types and saves -- exactly like clicking today in the
 * calendar.
 */
@Component({
  selector: 'app-settings-daily',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SettingsPane, SettingsCard, I18nPipe],
  template: `<app-settings-pane [title]="'settings.daily.title' | t"><app-set-card section="daily" [rows]="rows()" /></app-settings-pane>`,
})
export class SettingsDaily {
  private readonly settings = inject(SettingsService);
  private readonly ws = inject(WorkspaceService);
  private readonly entry = inject(EntryTemplateService);
  private readonly t = inject(I18nService).facade.t;

  protected readonly rows = computed<readonly SettingsRowData[]>(() => {
    const daily = this.settings.draft()?.daily;
    if (daily === undefined) {
      return [];
    }
    const folder: SettingsRowData = {
      key: 'daily.dir', id: 'daily-dir', label: this.t('settings.daily.folder'),
      description: this.t('settings.daily.folder_desc'),
      // As typed: `normalizeAppConfig` trims on save.
      text: { value: daily.dir, live: true, onChange: (dir) => this.settings.patchDaily({ dir }) },
    };
    return [
      {
        key: 'daily.open', id: 'daily-open', label: this.t('settings.daily.open_on_start'),
        description: this.t('settings.daily.open_hint'),
        toggle: { value: daily.openOnStartup, onChange: (openOnStartup) => this.settings.patchDaily({ openOnStartup }) },
      },
      // In a workspace the folder is the workspace's (req-600): Settings → Workspace, Notes in the main folder.
      ...(this.ws.enabled() ? [] : [folder]),
      {
        key: 'daily.entry', label: this.t('settings.daily.entry'),
        description: this.entry.path(),
        buttons: [{ icon: 'external-link', label: this.t('settings.daily.entry_open'), action: 'open-entry', onClick: () => void this.entry.open() }],
      },
    ];
  });
}
