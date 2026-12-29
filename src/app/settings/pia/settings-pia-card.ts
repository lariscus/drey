// i18n: catalog
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { assistantNameProblem } from '../../../../shared/app-config';
import { DEFAULT_STANDING_NAMES } from '../../../../shared/i18n';
import { I18nPipe, I18nService } from '../../i18n';
import { CommentAuthorService } from '../../services/comment-author.service';
import { SettingsService } from '../../services/settings.service';
import { SettingsCard, SettingsRow } from '../settings-card/settings-card';

/**
 * Settings, Pia: her switch (ADR-0219), her name, and whether she speaks by herself (ADR-0214). The name is taken when the field is left; a text that cannot be a name
 * stays in the field with the reason and is not stored. While a plugin's name is in force the field shows that one, greyed.
 */
@Component({
  selector: 'app-settings-pia-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, SettingsCard, SettingsRow],
  templateUrl: './settings-pia-card.html',
})
export class SettingsPiaCard {
  protected readonly settings = inject(SettingsService);
  private readonly i18n = inject(I18nService);
  private readonly owner = inject(CommentAuthorService);

  /** What the owner typed that cannot be a name; null: the stored one stands. */
  private readonly refused = signal<string | null>(null);
  private readonly stored = computed(() => this.settings.draft()?.assistant.name ?? '');
  protected readonly shipped = DEFAULT_STANDING_NAMES['pia'];
  protected readonly speaksUp = computed(() => this.settings.draft()?.assistant.speaksUp !== false);
  protected readonly byPlugin = computed(() => this.i18n.isNamedByPlugin('pia'));
  /** The key of the reason it cannot be one. */
  protected readonly problem = computed(() => {
    const reason = this.byPlugin() ? null : this.problemOf(this.refused() ?? this.stored());
    return reason === null ? null : (`settings.assistant.name.${reason}` as const);
  });
  protected readonly shown = computed(() => (this.byPlugin() ? this.i18n.names()['pia'] : (this.refused() ?? this.stored())));
  protected readonly description = computed(() =>
    this.byPlugin() ? this.i18n.t('settings.assistant.name.plugin', { pia: this.i18n.names()['pia'] }) : this.i18n.t('settings.assistant.name.hint'),
  );

  private problemOf(text: string): ReturnType<typeof assistantNameProblem> {
    return assistantNameProblem(text, this.owner.name() ?? '');
  }

  protected take(text: string): void {
    const refused = this.problemOf(text) !== null;
    this.refused.set(refused ? text : null);
    if (!refused) {
      this.settings.setAssistantName(text.trim());
    }
  }
}
