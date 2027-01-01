// i18n: catalog
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import type { MessageKey } from '../../../../shared/i18n';
import type { SkillLeftOut, SkillView } from '../../../../shared/ipc/skills';
import { I18nPipe, I18nService } from '../../i18n';
import { Icon } from '../../icons/icon';
import { pressDay, skillKey, SkillListService, SkillRemover } from '../../skill-list';
import { piaOn } from '../../../../shared/pia-switch';
import { SettingsService } from '../../services/settings.service';
import { SettingsCard } from '../settings-card/settings-card';

const LEFT: Readonly<Record<SkillLeftOut, MessageKey>> = {
  'same-name': 'settings.skills.left.same_name',
  'no-room': 'settings.skills.left.no_room',
  private: 'settings.skills.left.private',
  closed: 'settings.skills.left.closed',
};

interface SkillRow {
  readonly key: string;
  readonly skill: SkillView;
  /** He may switch it here; one of a plugin goes with its plugin. */
  readonly switchable: boolean;
  readonly inUse: boolean;
  readonly version: string;
  /** Why it does not go along with a message although it is switched on, or cannot be put into use. */
  readonly left: string;
  /** The profiles of agents that have it. */
  readonly agents: string;
}

/**
 * Settings, Pia, *Skills*: every text of the prompts folders and every skill of a plugin folder he agreed to, whether a version is in use, and whether
 * Pia may take it by itself, and, while a plugin says so, which agents have it (ADR-0235). A version is put into use above the open text only, never here.
 */
@Component({
  selector: 'app-settings-skills',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, Icon, SettingsCard],
  templateUrl: './settings-skills.html',
  styleUrl: './settings-skills.css',
})
export class SettingsSkills {
  protected readonly list = inject(SkillListService);
  private readonly files = inject(SkillRemover);
  private readonly i18n = inject(I18nService);
  private readonly settings = inject(SettingsService);
  /** Her column; without her the list is there for the agents alone. */
  protected readonly pia = computed(() => piaOn(this.settings.draft()));

  protected readonly rows = computed(() =>
    this.list.skills().map((skill): SkillRow => ({
      key: skillKey(skill),
      skill,
      switchable: skill.state !== 'draft' && skill.from === undefined,
      inUse: skill.state !== 'draft',
      version: this.versionOf(skill),
      left: [skill.left === undefined ? '' : this.i18n.t(LEFT[skill.left]), skill.tooLong === true ? this.i18n.t('settings.skills.version.too_long') : ''].filter((one) => one !== '').join(' '),
      agents: this.agentsOf(skill),
    })),
  );

  constructor() {
    void this.list.load();
  }

  /** The skill with all that lies in its folder, or the one prompt file; asked first, to the recycle bin. */
  protected async remove({ vaultId, path, kind }: SkillView): Promise<void> {
    const relativePath = kind === 'skill' ? path.slice(0, path.lastIndexOf('/')) : path;
    await this.files.deleteEntries([{ vaultId, entry: { name: relativePath.split('/').pop()!, relativePath, type: kind === 'skill' ? 'directory' : 'file' } }]);
  }

  private agentsOf({ kind, path, from }: SkillView): string {
    return kind === 'skill' && from === undefined ? (this.list.users()?.[path.split('/').at(-2)!.toLowerCase()] ?? []).join(', ') : '';
  }

  private versionOf({ kind, state, pressedAt, from }: SkillView): string {
    if (from !== undefined) {
      return this.i18n.t('settings.skills.version.plugin', { name: from });
    }
    if (state === 'draft' || pressedAt === undefined) {
      return this.i18n.t(kind === 'prompt' ? 'skill_tab.line.only_slash' : 'settings.skills.version.draft');
    }
    return this.i18n.t(state === 'in-use' ? 'settings.skills.version.in_use' : 'settings.skills.version.changed', { day: pressDay(this.i18n.locale, pressedAt) });
  }
}
