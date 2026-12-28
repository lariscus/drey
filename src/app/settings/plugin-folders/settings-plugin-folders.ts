// i18n: catalog
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import type { AgentPluginView } from '../../../../shared/ipc/agent-plugins';
import type { MessageKey } from '../../../../shared/i18n';
import { visibleLine } from '../../../../shared/visible-text';
import { I18nPipe, I18nService } from '../../i18n';
import { Icon } from '../../icons/icon';
import { pressDay } from '../../skill-list';
import { SettingsCard, SettingsRow } from '../settings-card/settings-card';
import { shownSkill, startOf, type ShownSkill } from './folder-content';
import { PluginFolders, PLUGIN_FOLDERS_SECTION } from './plugin-folders.service';
import { serverPlace } from './server-place';

interface FolderRow {
  readonly view: AgentPluginView;
  readonly name: string;
  readonly title: string;
  readonly folder: string;
  readonly open: boolean;
  /** What is in it; where the folder differs, why and what stays in use. */
  readonly line: string;
  readonly warning: string;
  readonly skills: readonly ShownSkill[];
  readonly servers: readonly { readonly name: string; readonly shown: string; readonly place: MessageKey; readonly start: string; readonly allowed: boolean }[];
}

/** Settings, Assistant, *Plugin folders*: the folders in the Agent Plugins form he agreed to (ADR-0204). */
@Component({
  selector: 'app-settings-plugin-folders',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, Icon, SettingsCard, SettingsRow],
  // He comes back from the program he edited a folder in.
  host: { '(window:focus)': 'folders.load()' },
  templateUrl: './settings-plugin-folders.html',
  styleUrl: './settings-plugin-folders.css',
})
export class SettingsPluginFolders {
  protected readonly folders = inject(PluginFolders);
  private readonly i18n = inject(I18nService);
  protected readonly section = PLUGIN_FOLDERS_SECTION;

  protected readonly rows = computed(() => this.folders.views().map((view) => this.rowOf(view)));

  constructor() {
    void this.folders.load();
  }

  protected showChanges({ agreed, now }: AgentPluginView, from: EventTarget | null): void {
    if (now.kind === 'changed') {
      this.folders.open({ kind: 'changes', agreed, look: now.look }, from);
    }
  }

  private rowOf(view: AgentPluginView): FolderRow {
    const { agreed } = view;
    return {
      view,
      name: agreed.name,
      title: visibleLine(agreed.title),
      folder: visibleLine(agreed.folder),
      open: this.folders.unfolded().has(agreed.name),
      ...this.stateOf(view),
      skills: agreed.skills.map(shownSkill),
      servers: agreed.servers.map((server) => ({
        name: server.name,
        shown: visibleLine(server.name),
        place: serverPlace(server, 'list'),
        start: startOf(server),
        allowed: agreed.approvals.some((one) => one.server === server.name && one.approval === 'allow'),
      })),
    };
  }

  private stateOf(view: AgentPluginView): Pick<FolderRow, 'line' | 'warning'> {
    const { agreed, now } = view;
    if (now.kind === 'same' || now.kind === 'reading') {
      return { line: this.countOf(view), warning: '' };
    }
    const day = pressDay(this.i18n.locale, agreed.agreedAt);
    if (now.kind === 'changed') {
      return { line: this.i18n.t('settings.folders.old_stays', { day }), warning: this.i18n.t('settings.folders.changed') };
    }
    const { reason } = now.finding;
    return { line: this.i18n.t('settings.folders.agreed_stays', { day }), warning: this.i18n.t(reason === 'renamed' ? 'settings.folders.renamed' : reason === 'missing' ? 'settings.folders.gone' : 'settings.folders.unreadable') };
  }

  private countOf({ agreed: { skills, servers } }: AgentPluginView): string {
    const counts = [
      ...(skills.length === 0 ? [] : [this.i18n.t('settings.folders.skills', { n: skills.length })]),
      ...(servers.length === 0 ? [] : [this.i18n.t('settings.folders.servers', { n: servers.length })]),
    ];
    return counts.length === 0 ? this.i18n.t('settings.folders.nothing') : new Intl.ListFormat(this.i18n.locale, { type: 'unit' }).format(counts);
  }
}
