import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { I18nPipe, I18nService } from '../i18n';
import { Icon } from '../icons/icon';
import { onlyFromTheWeb, pressDay, pressMoment } from '../skill-list';
import { SkillFiles } from './skill-files';
import { SkillsService } from './skills.service';

/**
 * The line above an open skill: whether this text is in use, and the two things to do with it. The press is this
 * button and nothing else: it is no command, so neither a shortcut, a plugin nor a model reaches it.
 */
@Component({
  selector: 'app-skill-line',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, Icon, SkillFiles],
  templateUrl: './skill-line.html',
  styleUrl: './skill-line.css',
})
export class SkillLine {
  readonly docKey = input.required<string>();

  protected readonly skills = inject(SkillsService);
  private readonly i18n = inject(I18nService);

  protected readonly skill = computed(() => this.skills.of(this.docKey()));

  protected readonly state = computed(() => {
    const skill = this.skill();
    if (skill === null || skill.version === null) {
      return this.i18n.t(skill?.kind === 'prompt' ? 'skill_tab.line.only_slash' : 'skill_tab.line.draft');
    }
    return skill.state === 'in-use' ? this.i18n.t('skill_tab.line.in_use') : this.i18n.t('skill_tab.line.in_use_version', { day: pressDay(this.i18n.locale, skill.version.pressedAt) });
  });

  protected readonly more = computed(() => {
    const skill = this.skill();
    if (skill === null) {
      return '';
    }
    if (skill.state === 'in-use' && skill.version !== null) {
      return this.i18n.t('skill_tab.line.since', { when: pressMoment(this.i18n.locale, skill.version.pressedAt) });
    }
    if (skill.foreign.length > 0) {
      return this.i18n.t(onlyFromTheWeb(skill.foreign, this.i18n.t('confirm.foreign_web_search')) ? 'skill_tab.line.from_web' : 'skill_tab.line.from_others');
    }
    if (skill.state === 'draft') {
      return skill.kind === 'prompt' ? '' : this.i18n.t('skill_tab.line.not_yet');
    }
    return this.i18n.t('skill_tab.line.changed');
  });

  /** Whose text it is, by name, where the line only says that there is some. */
  protected readonly told = computed(() => {
    const skill = this.skill();
    return skill === null || skill.state === 'in-use' || skill.foreign.length === 0 ? '' : skill.foreign.join(', ');
  });
}
