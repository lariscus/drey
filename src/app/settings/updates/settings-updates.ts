// i18n: catalog
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import type { UpdateChannel } from '../../../../shared/config/schema';
import type { UpdateStatus } from '../../../../shared/ipc-api';
import { isPrerelease } from '../../../../shared/updates';
import { I18nPipe, I18nService } from '../../i18n';
import { UpdateService } from '../../services/update.service';
import { SettingsService } from '../../services/settings.service';
import { SettingsCard, SettingsRow, type SettingsRowData } from '../settings-card/settings-card';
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
  private readonly settings = inject(SettingsService);
  protected readonly update = inject(UpdateService);
  private readonly i18n = inject(I18nService);
  private readonly t = this.i18n.facade.t;

  protected readonly updates = computed(() => this.settings.draft()?.updates ?? null);

  protected readonly rows = computed<readonly SettingsRowData[]>(() => {
    const updates = this.updates();
    const choosable = this.update.status()?.updatesItself ?? true;
    // *My versions* only where Drey can install one: an installed Drey on Windows.
    const channels: readonly UpdateChannel[] = ['stable', 'development', ...(this.update.status()?.ownVersions === true ? (['own'] as const) : [])];
    return updates === null ? [] : [
      {
        key: 'updates.check-on-start', id: 'updates-check-on-start', label: this.t('settings.updates.check_on_start'),
        toggle: { value: updates.checkOnStartup, onChange: (checkOnStartup) => this.settings.patchUpdates({ checkOnStartup }) },
      },
      {
        key: 'updates.channel', id: 'updates-channel', label: this.t('settings.updates.channel'),
        description: this.channelLine(choosable),
        select: {
          value: updates.channel, disabled: !choosable, title: choosable ? '' : this.t('settings.updates.channel.unsupported'),
          options: channels.map((id) => ({ value: id, label: this.t(`settings.updates.channel.${id}`) })),
          onChange: (channel) => this.settings.patchUpdates({ channel: channel as UpdateChannel }),
        },
      },
    ];
  });

  protected readonly isOwn = computed(() => this.update.status()?.ownVersions === true && this.updates()?.channel === 'own');

  /** One line under the choice: why it is greyed, that Stable does not go back, or what Development is. */
  private channelLine(choosable: boolean): string {
    if (!choosable) {
      return this.i18n.t('settings.updates.channel.unsupported');
    }
    if (this.isOwn()) {
      return this.i18n.t('settings.updates.channel.own_desc');
    }
    const current = this.update.status()?.currentVersion;
    const stays = this.updates()?.channel === 'stable' && current !== undefined && isPrerelease(current);
    return this.i18n.t(stays ? 'settings.updates.channel.stays' : 'settings.updates.channel.desc');
  }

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

  protected readonly skippedRow = computed<SettingsRowData | null>(() => {
    const version = this.updates()?.skippedVersion ?? null;
    return version === null ? null : {
      key: 'updates.skipped',
      // An own version is named as it is called; any other one is Drey's.
      label: this.t(version.includes(' ') ? 'settings.updates.skipped_own' : 'settings.updates.skipped', { version }),
      buttons: [{ label: this.t('settings.updates.ask_again'), onClick: () => this.settings.patchUpdates({ skippedVersion: null }) }],
    };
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

  /** A choice made just now is stored first: the check runs in the main process and reads it there. */
  protected onCheck(): void {
    void this.settings.flush().then(() => this.update.checkNow());
  }
}
