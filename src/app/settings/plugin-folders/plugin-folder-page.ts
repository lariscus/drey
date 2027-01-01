// i18n: catalog
import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { addressOf, type PackageContent } from '../../../../shared/agent-plugins';
import type { MessageKey } from '../../../../shared/i18n';
import { visibleLine } from '../../../../shared/visible-text';
import { DiffView } from '../../diff-view';
import { I18nPipe, I18nService } from '../../i18n';
import { Icon } from '../../icons/icon';
import { SettingsCard, SettingsRow } from '../settings-card/settings-card';
import { SettingsPane } from '../settings-pane/settings-pane';
import { changesOf, entryOf, shownSkill, type ServerChange, type SkillChange } from './folder-content';
import { PluginFolders, sectionOf, SKILLS_SECTION, type FolderPage } from './plugin-folders.service';
import { serverPlace } from './server-place';

const SERVER_WAYS: Readonly<Record<Exclude<ServerChange['way'], 'new'>, MessageKey>> = {
  address: 'settings.folders.server.address',
  command: 'settings.folders.server.command',
  changed: 'settings.folders.server.changed',
  removed: 'settings.folders.way.removed',
};

/** One page of a plugin folder, of a source on GitHub or of a plugin's skill: everything in it before he agrees, what is different by now, or one skill. */
@Component({
  selector: 'app-plugin-folder-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DiffView, I18nPipe, Icon, NgTemplateOutlet, SettingsCard, SettingsPane, SettingsRow],
  templateUrl: './plugin-folder-page.html',
  styleUrl: './plugin-folder-page.css',
})
export class PluginFolderPage {
  readonly page = input.required<FolderPage>();
  protected readonly folders = inject(PluginFolders);
  private readonly i18n = inject(I18nService);

  protected readonly title = computed(() => {
    const page = this.page();
    if (page.kind === 'skill') {
      return this.skill()?.name ?? '';
    }
    if (page.look.content.origin?.kind === 'plugin') {
      return shownSkill(page.look.content.skills[0]!).name;
    }
    return page.kind === 'add'
      ? this.i18n.t('settings.folders.add_title', { name: visibleLine(page.look.content.title) })
      : this.i18n.t('settings.folders.changes_title', { name: visibleLine(page.agreed.title) });
  });

  protected readonly list = computed((): MessageKey => (sectionOf(this.page()) === SKILLS_SECTION ? 'settings.skills.title' : 'settings.folders.title'));
  protected readonly backTo = computed((): MessageKey => (sectionOf(this.page()) === SKILLS_SECTION ? 'settings.skills.back' : 'settings.folders.back'));

  /** In force, or of a plugin: what a model gets, whatever lies at its place by now. */
  protected readonly skill = computed(() => {
    const page = this.page();
    const found = page.kind === 'skill' ? page.content.skills.find(({ path }) => path === page.path) : undefined;
    return found === undefined ? null : shownSkill(found);
  });

  protected readonly adding = computed(() => {
    const page = this.page();
    if (page.kind !== 'add') {
      return null;
    }
    const { content, folder } = page.look;
    const { origin } = content;
    return {
      description: visibleLine(content.description ?? ''),
      folder: origin === undefined ? visibleLine(folder) : placeOf(content),
      skills: content.skills.map(shownSkill),
      servers: content.servers.map((server) => ({ name: visibleLine(server.name), place: serverPlace(server, 'look'), entry: entryOf(server) })),
    };
  });

  protected readonly changes = computed(() => {
    const page = this.page();
    return page.kind === 'changes' ? changesOf(page.agreed, page.look.content) : null;
  });

  /** Where the two versions of a source on GitHub are from. */
  protected readonly versions = computed(() => {
    const page = this.page();
    return page.kind === 'changes' && page.look.content.origin?.kind === 'github' ? `${placeOf(page.agreed)} → ${visibleLine(page.look.content.version ?? '')}` : '';
  });

  /** The source that can be taken away here; null: none. */
  protected readonly source = computed(() => {
    const page = this.page();
    return page.kind === 'skill' ? (page.source ?? null) : page.kind === 'changes' && page.agreed.origin?.kind === 'github' ? page.agreed.name : null;
  });

  protected readonly agreeKey = computed((): MessageKey => {
    const page = this.page();
    return page.kind !== 'add' ? 'settings.folders.agree_changes' : page.look.content.origin?.kind === 'plugin' ? 'settings.skills.agree_on' : 'settings.folders.agree_add';
  });

  protected readonly unused = computed(() => {
    const page = this.page();
    return page.kind === 'skill' ? [] : page.look.findings.map((finding) => ({ at: visibleLine(finding.at), reason: this.folders.reasonOf(finding) }));
  });

  protected agree(from: EventTarget | null): void {
    const page = this.page();
    if (page.kind !== 'skill') {
      void this.folders.agree(page, from);
    }
  }

  protected skillLine({ way, line }: SkillChange): string {
    return way === 'new' ? this.i18n.t('settings.folders.way.new', { what: line }) : this.i18n.t(way === 'removed' ? 'settings.folders.way.removed' : 'settings.folders.way.changed');
  }

  protected serverLine({ way, server }: ServerChange): string {
    return way === 'new' ? this.i18n.t('settings.folders.way.new', { what: this.i18n.t(serverPlace(server, 'look')) }) : this.i18n.t(SERVER_WAYS[way]);
  }
}

/** As he typed it, with its version: `github.com/acme/skills, v1.4`; of a plugin's skill the plugin. */
const placeOf = ({ origin, title, version }: PackageContent): string => visibleLine(origin?.kind === 'github' ? `${addressOf(origin)}, ${version}` : title);
