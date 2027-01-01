// i18n: catalog
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { assistantNameProblem } from '../../../../shared/app-config';
import { DEFAULT_STANDING_NAMES } from '../../../../shared/i18n';
import { I18nService } from '../../i18n';
import { CommentAuthorService } from '../../services/comment-author.service';
import { SettingsService } from '../../services/settings.service';
import { SettingsCard, type SettingsRowData } from '../settings-card/settings-card';

/**
 * Settings, Pia: her switch (ADR-0219), her name, and whether she speaks by herself (ADR-0214). The name is taken when the field is left; a text that cannot be a name
 * stays in the field with the reason and is not stored. While a plugin's name is in force the field shows that one, greyed.
 */
@Component({
  selector: 'app-settings-pia-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SettingsCard],
  template: `<app-set-card section="name" [rows]="rows()" />`,
})
export class SettingsPiaCard {
  private readonly settings = inject(SettingsService);
  private readonly i18n = inject(I18nService);
  private readonly owner = inject(CommentAuthorService);

  /** What the owner typed that cannot be a name; null: the stored one stands. */
  private readonly refused = signal<string | null>(null);
  private readonly stored = computed(() => this.settings.draft()?.assistant.name ?? '');
  private readonly byPlugin = computed(() => this.i18n.isNamedByPlugin('pia'));
  /** The key of the reason it cannot be one. */
  private readonly problem = computed(() => {
    const reason = this.byPlugin() ? null : this.problemOf(this.refused() ?? this.stored());
    return reason === null ? null : (`settings.assistant.name.${reason}` as const);
  });

  protected readonly rows = computed<readonly SettingsRowData[]>(() => {
    const { t } = this.i18n.facade;
    const disabled = this.byPlugin();
    const problem = this.problem();
    const description = disabled ? t('settings.assistant.name.plugin', { pia: this.i18n.names()['pia'] }) : t('settings.assistant.name.hint');
    return [
      {
        key: 'assistant.on', id: 'pia-on', label: t('settings.assistant.title'),
        description: t('settings.pia.on_hint'),
        toggle: { value: true, onChange: (on) => this.settings.setPiaOn(on) },
      },
      {
        key: 'assistant.name', id: 'assistant-name', label: t('settings.assistant.section.name'),
        description,
        lines: problem === null ? [] : [{ text: t(problem), status: 'error', role: 'alert' }],
        text: {
          value: disabled ? this.i18n.names()['pia'] : (this.refused() ?? this.stored()), placeholder: DEFAULT_STANDING_NAMES['pia'],
          disabled, title: disabled ? description : '', invalid: problem !== null, onChange: (text) => this.take(text),
        },
      },
      {
        key: 'assistant.speaks-up', id: 'pia-speaks-up', label: t('settings.pia.speaks_up'),
        description: t('settings.pia.speaks_up_hint'),
        toggle: { value: this.settings.draft()?.assistant.speaksUp !== false, onChange: (on) => this.settings.setPiaSpeaksUp(on) },
      },
    ];
  });

  private problemOf(text: string): ReturnType<typeof assistantNameProblem> {
    return assistantNameProblem(text, this.owner.name() ?? '');
  }

  private take(text: string): void {
    const refused = this.problemOf(text) !== null;
    this.refused.set(refused ? text : null);
    if (!refused) {
      this.settings.setAssistantName(text.trim());
    }
  }
}
