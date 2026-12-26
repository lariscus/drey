// i18n: catalog
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import type { UpdateChannel } from '../../../../shared/config/schema';
import type { UpdateStatus } from '../../../../shared/ipc-api';
import type { MessageKey } from '../../../../shared/i18n';
import { isPrerelease } from '../../../../shared/updates';
import { I18nPipe, I18nService } from '../../i18n';
import { UpdateService } from '../../services/update.service';
import { SettingsService } from '../../services/settings.service';
import { SettingsCard, SettingsRow } from '../settings-card/settings-card';
import { SettingsKeptVersions } from './settings-kept-versions';
import { SettingsOwnVersions } from './settings-own-versions';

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
  imports: [I18nPipe, SettingsCard, SettingsKeptVersions, SettingsOwnVersions, SettingsRow],
  host: { style: 'display: contents' }, // i18n-ignore: a style, not text
  templateUrl: './settings-updates.html',
  styleUrl: './settings-updates.css',
})
export class SettingsUpdates {
  protected readonly settings = inject(SettingsService);
  protected readonly update = inject(UpdateService);
  private readonly i18n = inject(I18nService);

  protected readonly updates = computed(() => this.settings.draft()?.updates ?? null);

  /** *My versions* only where Drey can install one: an installed Drey on Windows. */
  protected readonly channels = computed<ReadonlyArray<{ id: UpdateChannel; labelKey: MessageKey }>>(() => [
    { id: 'stable', labelKey: 'settings.updates.channel.stable' },
    { id: 'development', labelKey: 'settings.updates.channel.development' },
    ...(this.update.status()?.ownVersions === true ? [{ id: 'own', labelKey: 'settings.updates.channel.own' } as const] : []),
  ]);

  protected readonly isOwn = computed(() => this.update.status()?.ownVersions === true && this.updates()?.channel === 'own');

  protected readonly choosable = computed(() => this.update.status()?.updatesItself ?? true);

  /** One line under the choice: why it is greyed, that Stable does not go back, or what Development is. */
  protected readonly channelLine = computed<string>(() => {
    if (!this.choosable()) {
      return this.i18n.t('settings.updates.channel.unsupported');
    }
    if (this.isOwn()) {
      return this.i18n.t('settings.updates.channel.own_desc');
    }
    const current = this.update.status()?.currentVersion;
    const stays = this.updates()?.channel === 'stable' && current !== undefined && isPrerelease(current);
    return this.i18n.t(stays ? 'settings.updates.channel.stays' : 'settings.updates.channel.desc');
  });

  /** The installed plugins the found version would stop, named before a download. */
  protected readonly stopsPlugins = computed<string | null>(() => {
    const names = this.canDownload() ? (this.update.status()?.stopsPlugins ?? []) : [];
    return names.length === 0 ? null : this.i18n.t('settings.updates.stops_plugins', { count: names.length, names: names.join(', ') });
  });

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
        return this.update.upToDateText(status);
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

  /** An own version is named as it is called; any other one is Drey's. */
  protected readonly skippedLine = computed<string>(() => {
    const version = this.updates()?.skippedVersion ?? '';
    return this.i18n.t(version.includes(' ') ? 'settings.updates.skipped_own' : 'settings.updates.skipped', { version });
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

  protected onChannelChange(channel: UpdateChannel): void {
    this.settings.patchUpdates({ channel });
  }

  /** A choice made just now is stored first: the check runs in the main process and reads it there. */
  protected onCheck(): void {
    void this.settings.flush().then(() => this.update.checkNow());
  }

  protected onClearSkip(): void {
    this.settings.patchUpdates({ skippedVersion: null });
  }
}
