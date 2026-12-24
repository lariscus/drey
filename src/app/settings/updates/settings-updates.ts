// i18n: catalog
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import type { UpdateStatus } from '../../../../shared/ipc-api';
import { I18nPipe, I18nService } from '../../i18n';
import { UpdateService } from '../../services/update.service';
import { SettingsService } from '../../services/settings.service';
import { SettingsCard, SettingsRow } from '../settings-card/settings-card';

/**
 * "Updates" settings category (milestone 82, ADR-0074): the startup-check
 * switch (the draft, like every Settings field) and the live flow status
 * (the `UpdateService` mirror of the main-side state machine -- one short
 * status line per phase, a progress bar while downloading, and the trigger
 * buttons, whose asks and results are native dialogs from main).
 */
@Component({
  selector: 'app-settings-updates',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, SettingsCard, SettingsRow],
  host: { style: 'display: contents' }, // i18n-ignore: a style, not text
  templateUrl: './settings-updates.html',
  styleUrl: './settings-updates.css',
})
export class SettingsUpdates {
  protected readonly settings = inject(SettingsService);
  protected readonly update = inject(UpdateService);
  private readonly i18n = inject(I18nService);

  protected readonly updates = computed(() => this.settings.draft()?.updates ?? null);

  protected readonly statusLine = computed<string | null>(() => {
    const status: UpdateStatus | null = this.update.status();
    if (status === null) {
      return null;
    }
    const version = status.availableVersion ?? status.currentVersion;
    switch (status.phase) {
      case 'unsupported':
        return this.i18n.t('settings.updates.status.unsupported');
      case 'idle':
        return this.i18n.t('settings.updates.status.idle');
      case 'checking':
        return this.i18n.t('settings.updates.status.checking');
      case 'up-to-date':
        return this.i18n.t('settings.updates.status.up_to_date', { version: status.currentVersion });
      case 'available':
        return this.i18n.t('settings.updates.status.available', { version });
      case 'downloading':
        return this.i18n.t('settings.updates.status.downloading', { version, percent: status.progressPercent ?? 0 });
      case 'downloaded':
        return this.i18n.t('settings.updates.status.downloaded', { version });
      case 'error':
        return this.i18n.t('settings.updates.status.failed');
    }
  });

  /** The bar's fill while a download runs; null otherwise (an object, so 0 % still draws the bar). */
  protected readonly downloadPercent = computed<{ value: number } | null>(() => {
    const status = this.update.status();
    return status?.phase === 'downloading' ? { value: status.progressPercent ?? 0 } : null;
  });

  protected readonly busy = computed(
    () => this.update.status()?.phase === 'checking' || this.update.status()?.phase === 'downloading',
  );

  protected canDownload(): boolean {
    return this.update.status()?.phase === 'available';
  }

  protected canInstall(): boolean {
    return this.update.status()?.phase === 'downloaded';
  }

  protected onStartupChange(on: boolean): void {
    this.settings.patchUpdates({ checkOnStartup: on });
  }

  protected onClearSkip(): void {
    this.settings.patchUpdates({ skippedVersion: null });
  }
}
