// i18n: catalog
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { I18nPipe } from '../../i18n';
import { EntryTemplateService } from '../../services/entry-template.service';
import { WorkspaceService } from '../../workspace';
import { SettingsService } from '../../services/settings.service';
import { Icon } from '../../icons/icon';
import { SettingsCard, SettingsRow } from '../settings-card/settings-card';
import { SettingsPane } from '../settings-pane/settings-pane';

/**
 * "Daily notes" settings category: whether the app opens today's daily
 * note on startup, the vault folder the notes live in, and the entry
 * block — the file `<templates>/entry.md` (req-527), opened as a tab.
 *
 * The startup note opens as an unsaved draft tab -- nothing is written
 * until the user types and saves -- exactly like clicking today in the
 * calendar.
 *
 * Pure view over `SettingsService`'s self-saving draft.
 */
@Component({
  selector: 'app-settings-daily',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SettingsPane, SettingsCard, SettingsRow, I18nPipe, Icon],
  templateUrl: './settings-daily.html',
})
export class SettingsDaily {
  protected readonly settings = inject(SettingsService);
  /** The folder row shows only on plain vaults; a workspace keeps its own (req-600). */
  protected readonly ws = inject(WorkspaceService);

  protected readonly daily = computed(() => this.settings.draft()?.daily ?? null);
  protected readonly entry = inject(EntryTemplateService);

  protected onOpenOnStartupChange(on: boolean): void {
    this.settings.patchDaily({ openOnStartup: on });
  }

  // Fires on every keystroke and writes straight into the draft -- trimming
  // here would rewrite the bound [value] mid-typing and eat a just-pressed
  // space; normalizeAppConfig trims and validates on save, which is where
  // it belongs.
  protected onDirChange(dir: string): void {
    this.settings.patchDaily({ dir });
  }
}
