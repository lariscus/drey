// i18n: catalog
import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, viewChild } from '@angular/core';
import { packageOfPlace, isBroughtPlace } from '../../../../shared/agent-plugins';
import type { MessageKey } from '../../../../shared/i18n';
import type { SkillLeftOut, SkillView } from '../../../../shared/ipc/skills';
import { I18nPipe, I18nService } from '../../i18n';
import { Icon } from '../../icons/icon';
import { pressDay, skillKey, SkillListService, SkillRemover } from '../../skill-list';
import { piaOn } from '../../../../shared/pia-switch';
import { SettingsService } from '../../services/settings.service';
import { SettingsCard } from '../settings-card/settings-card';
import { SkillSources } from './skill-sources.service';

const LEFT: Readonly<Record<SkillLeftOut, MessageKey>> = {
  'same-name': 'settings.skills.left.same_name',
  'no-room': 'settings.skills.left.no_room',
  private: 'settings.skills.left.private',
  closed: 'settings.skills.left.closed',
};

interface SkillRow {
  readonly key: string;
  readonly skill: SkillView;
  /** Why he cannot switch it here; null: he can. */
  readonly fixed: MessageKey | null;
  /** A file of his own, which can be deleted. */
  readonly own: boolean;
  /** There is a page to open: not for a skill of a plugin folder, which has it under its folder. */
  readonly opens: boolean;
  readonly inUse: boolean;
  readonly version: string;
  /** A newer one lies where it came from, or why that is not known. */
  readonly news: string;
  readonly changed: boolean;
  /** Why it does not go along with a message although it is switched on, or cannot be put into use. */
  readonly left: string;
  /** The profiles of agents that have it. */
  readonly agents: string;
}

/**
 * Settings, Pia, *Skills*: every text of the prompts folders, every skill of a package he agreed to and those his plugins bring, whether a version is in use, and whether
 * Pia may take it by itself, and, while a plugin says so, which agents have it (ADR-0235). A version is put into use on the page with its text only, never here.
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
  protected readonly sources = inject(SkillSources);
  private readonly files = inject(SkillRemover);
  private readonly i18n = inject(I18nService);
  private readonly settings = inject(SettingsService);
  /** Her column; without her the list is there for the agents alone. */
  protected readonly pia = computed(() => piaOn(this.settings.draft()));

  protected readonly rows = computed(() =>
    this.list.skills().map((skill): SkillRow => {
      const source = this.sources.rowOf(skill);
      const own = skill.from === undefined;
      return {
        key: skillKey(skill),
        skill,
        fixed: fixedOf(skill, source !== null),
        own,
        opens: own || source !== null,
        inUse: skill.state !== 'draft',
        version: source?.version ?? this.versionOf(skill),
        news: source?.news ?? '',
        changed: source?.changed ?? false,
        left: [skill.left === undefined ? '' : this.i18n.t(LEFT[skill.left]), own && skill.tooLong === true ? this.i18n.t('settings.skills.version.too_long') : ''].filter((one) => one !== '').join(' '),
        agents: this.agentsOf(skill),
      };
    }),
  );
  /** Of several skills with one folder name the one an agent gets: his own, one a plugin brings, one he agreed to. */
  private readonly given = computed(() => {
    const first = new Map<string, SkillView>();
    [...this.list.skills()]
      .filter(({ kind }) => kind === 'skill')
      .sort((a, b) => rankOf(a) - rankOf(b))
      .forEach((skill) => first.set(folderOf(skill), first.get(folderOf(skill)) ?? skill));
    return new Set(first.values());
  });

  private readonly field = viewChild<ElementRef<HTMLInputElement>>('address');

  constructor() {
    effect(() => this.field()?.nativeElement.focus());
    void this.list.load();
    void this.sources.load();
  }

  protected switch(skill: SkillView, box: HTMLInputElement): void {
    const on = box.checked;
    box.checked = !on; // drawn by what is kept, not by the press
    void this.sources.switch(skill, on, box);
  }

  protected open(skill: SkillView, from: EventTarget | null): void {
    if (skill.from === undefined) {
      this.list.open(skill);
    } else {
      void this.sources.open(skill, from);
    }
  }

  /** The skill with all that lies in its folder, or the one prompt file; asked first, to the recycle bin. */
  protected async remove({ vaultId, path, kind }: SkillView): Promise<void> {
    const relativePath = kind === 'skill' ? path.slice(0, path.lastIndexOf('/')) : path;
    await this.files.deleteEntries([{ vaultId, entry: { name: relativePath.split('/').pop()!, relativePath, type: kind === 'skill' ? 'directory' : 'file' } }]);
  }

  private agentsOf(skill: SkillView): string {
    return this.given().has(skill) ? (this.list.users()?.[folderOf(skill)] ?? []).join(', ') : '';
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

const folderOf = ({ path }: SkillView): string => path.split('/').at(-2)?.toLowerCase() ?? '';
const rankOf = ({ vaultId, from }: SkillView): number => (from === undefined ? 0 : isBroughtPlace(packageOfPlace(vaultId) ?? '') ? 1 : 2);

function fixedOf(skill: SkillView, hasSource: boolean): MessageKey | null {
  if (skill.from === undefined) {
    return skill.state === 'draft' ? 'settings.skills.by_itself.press_first' : null;
  }
  return skill.tooLong === true ? 'settings.skills.by_itself.too_long' : hasSource ? null : 'settings.skills.by_itself.plugin';
}
