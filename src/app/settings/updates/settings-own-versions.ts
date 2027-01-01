import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { whenOf, type ShownVersion } from '../../../../shared/own-versions';
import { I18nPipe, I18nService } from '../../i18n';
import { SettingsService } from '../../services/settings.service';
import { UpdateService } from '../../services/update.service';
import { WorkspaceService } from '../../workspace';
import { SettingsRow, type SettingsRowData, type SettingsRowLine } from '../settings-card/settings-card';

/** Stands for the name of the command while the sentence around it is cut. */
const COMMAND_MARK = '|';

/** The rows of *Updates* for the owner's own versions (ADR-0165): the folder, what runs, and the way back. */
@Component({
  selector: 'app-settings-own-versions',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, SettingsRow],
  host: { style: 'display: contents' }, // i18n-ignore: a style, not text
  template: `
    <app-set-row [row]="folderRow()">
      <p sc-desc class="sc-desc">{{ folderLine[0] }}<strong>{{ 'settings.updates.folder_command' | t }}</strong>{{ folderLine[1] }}</p>
    </app-set-row>
    <app-set-row [row]="statusRow()" />
    @if (workedRow(); as row) {
      <app-set-row [row]="row" />
    }
  `,
})
export class SettingsOwnVersions {
  readonly folder = input.required<string>();

  private readonly update = inject(UpdateService);
  private readonly settings = inject(SettingsService);
  private readonly workspace = inject(WorkspaceService);
  private readonly i18n = inject(I18nService);
  private readonly t = this.i18n.facade.t;

  /** The sentence before and after the name of the command. */
  protected readonly folderLine = this.i18n.t('settings.updates.folder_desc', { command: COMMAND_MARK }).split(COMMAND_MARK);

  private readonly view = this.update.own;
  private readonly phase = computed(() => this.update.status()?.phase ?? 'idle');

  protected readonly folderRow = computed<SettingsRowData>(() => ({
    key: 'updates.folder', id: 'updates-folder', label: this.t('settings.updates.folder'),
    text: { value: this.folder(), wide: true, placeholder: this.t('settings.updates.folder_none'), onChange: (folder) => this.onFolder(folder) },
    buttons: [{ icon: 'folder', label: this.t('settings.updates.folder_choose'), onClick: () => void this.onChoose() }],
  }));

  protected readonly statusRow = computed<SettingsRowData>(() => {
    const phase = this.phase();
    const installable = phase === 'available' || phase === 'downloaded';
    return {
      key: 'updates.status', label: this.t('settings.updates.status'),
      lines: [...linesOf(this.runs(), this.contains()), ...linesOf(this.found()).map((line) => (phase === 'error' ? { ...line, status: 'error' as const } : line)), ...linesOf(this.heldBack())],
      buttons: [
        { label: this.t('settings.updates.check_now'), disabled: phase === 'checking' || phase === 'downloading' || this.folder() === '', onClick: () => this.onCheck() },
        ...(installable ? [{ label: this.t('settings.updates.install'), kind: 'primary' as const, onClick: () => this.onInstall() }] : []),
      ],
    };
  });

  protected readonly workedRow = computed<SettingsRowData | null>(() => {
    const worked = this.worked();
    const view = this.view();
    const canGoBack = Boolean(view?.worked) && !view?.noWayBack;
    return !worked ? null : {
      key: 'updates.worked', label: this.t('settings.updates.own.worked'),
      lines: linesOf(worked, view?.noWayBack || (canGoBack ? this.t('settings.updates.own.stays') : null)),
      buttons: canGoBack ? [{ label: this.t('settings.updates.own.go_back'), onClick: () => this.update.goBack() }] : [],
    };
  });

  private readonly runs = computed<string | null>(() => {
    const running = this.view()?.running;
    if (running === undefined) {
      return null;
    }
    return running.since === null
      ? this.i18n.t('settings.updates.own.runs', { version: running.label })
      : this.i18n.t('settings.updates.own.runs_since', { version: running.label, when: whenOf(this.i18n, running.since) });
  });

  private readonly contains = computed<string | null>(() => {
    const running = this.view()?.running;
    return running === undefined || running.title === '' ? null : this.i18n.t('settings.updates.own.contains', { title: titleOf(running) });
  });

  /** What the last look found. */
  private readonly found = computed<string | null>(() => {
    if (this.folder() === '') {
      return this.i18n.t('settings.updates.own.no_folder');
    }
    switch (this.phase()) {
      case 'checking':
        return this.i18n.t('settings.updates.status.checking');
      case 'up-to-date':
        return this.i18n.t('settings.updates.own.none');
      case 'available':
      case 'downloaded':
        return this.i18n.t('settings.updates.own.ready', { version: this.update.status()?.availableVersion ?? '' });
      case 'error':
        return this.update.status()?.error ?? null;
      default:
        return null;
    }
  });

  private readonly heldBack = computed<string | null>(() => {
    const held = this.view()?.heldBack ?? null;
    if (held === null || held.needsDrey) {
      return held === null ? null : this.i18n.t('settings.updates.own.needs_drey', { version: held.label });
    }
    return this.i18n.t('settings.updates.own.held_back', { version: held.label, names: held.plugins.join(', '), count: held.plugins.length });
  });

  private readonly worked = computed<string | null>(() => {
    const view = this.view();
    if (view === null) {
      return null;
    }
    const version = this.named(view.worked ?? view.running);
    if (view.worked === null) {
      return this.i18n.t('settings.updates.own.worked_now', { version });
    }
    const { until } = view.worked;
    return until === null ? version : this.i18n.t('settings.updates.own.worked_until', { version, when: whenOf(this.i18n, until) });
  });

  private named({ label, plugins }: ShownVersion): string {
    return plugins.length === 0 ? label : this.i18n.t('settings.updates.own.with', { version: label, plugins: plugins.join(', ') });
  }

  private onFolder(folder: string): void {
    this.settings.patchUpdates({ ownFolder: folder.trim() });
  }

  private async onChoose(): Promise<void> {
    const folder = await this.workspace.pickFolder(this.i18n.t('settings.updates.folder_choose'));
    if (folder !== null) {
      this.onFolder(folder);
    }
  }

  /** A folder chosen just now is stored first: main reads it there. */
  private onCheck(): void {
    void this.settings.flush().then(() => this.update.checkNow());
  }

  /** Main shows the notice, for a version it has copied and for one it copies first. */
  private onInstall(): void {
    if (this.phase() === 'downloaded') {
      this.update.install();
    } else {
      this.update.download();
    }
  }
}

/** The lines that say something. */
function linesOf(...texts: readonly (string | null)[]): SettingsRowLine[] {
  return texts.flatMap((text) => (text ? [{ text }] : []));
}

/** `Comment on a plan at the passage (T-0412)`. */
export function titleOf({ title, ticket }: Pick<ShownVersion, 'title' | 'ticket'>): string {
  return ticket === null ? title : `${title} (${ticket})`;
}
