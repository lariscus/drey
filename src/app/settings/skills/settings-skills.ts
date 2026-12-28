// i18n: catalog
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import type { MessageKey } from '../../../../shared/i18n';
import type { SkillLeftOut, SkillView } from '../../../../shared/ipc/skills';
import { I18nPipe, I18nService } from '../../i18n';
import { Icon } from '../../icons/icon';
import { pressDay, SkillListService, SkillRemover } from '../../skill-list';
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
}

/**
 * Settings, Assistant, *Skills*: every text of the prompts folders and every skill of a plugin folder he agreed to, whether a version is in use, and whether the
 * Assistant may take it by itself. A version is put into use above the open text only, never here.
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

  protected readonly rows = computed(() =>
    this.list.skills().map((skill): SkillRow => ({
      key: `${skill.vaultId}/${skill.path}`,
      skill,
      switchable: skill.state !== 'draft' && skill.from === undefined,
      inUse: skill.state !== 'draft',
      version: this.versionOf(skill),
      left: [skill.left === undefined ? '' : this.i18n.t(LEFT[skill.left]), skill.tooLong === true ? this.i18n.t('settings.skills.version.too_long') : ''].filter((one) => one !== '').join(' '),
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
