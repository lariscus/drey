// i18n: catalog
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { assistantNameProblem } from '../../../../shared/app-config';
import { I18nPipe, I18nService } from '../../i18n';
import { SettingsService } from '../../services/settings.service';
import { SettingsCard, SettingsRow } from '../settings-card/settings-card';

/**
 * Settings, Assistant, Name: what the assistant is called. Taken when the field is left; a text that cannot be a name
 * stays in the field with the reason and is not stored. While a plugin's name is in force the field shows that one, greyed.
 */
@Component({
  selector: 'app-settings-assistant-name',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, SettingsCard, SettingsRow],
  templateUrl: './settings-assistant-name.html',
})
export class SettingsAssistantName {
  private readonly settings = inject(SettingsService);
  private readonly i18n = inject(I18nService);

  /** What the owner typed that cannot be a name; null: the stored one stands. */
  private readonly refused = signal<string | null>(null);
  protected readonly byPlugin = computed(() => this.i18n.isNamedByPlugin('pia'));
  /** The key of the reason it cannot be one. */
  protected readonly problem = computed(() => {
    const reason = assistantNameProblem(this.refused() ?? '');
    return reason === null ? null : reason === 'user' ? 'settings.assistant.name.user' : 'settings.assistant.name.form';
  });
  protected readonly shown = computed(() => (this.byPlugin() ? this.i18n.names()['pia'] : (this.refused() ?? this.settings.draft()?.assistant.name ?? '')));
  protected readonly description = computed(() =>
    this.byPlugin() ? this.i18n.t('settings.assistant.name.plugin', { pia: this.i18n.names()['pia'] }) : this.i18n.t('settings.assistant.name.hint'),
  );

  protected take(text: string): void {
    const refused = assistantNameProblem(text) !== null;
    this.refused.set(refused ? text : null);
    if (!refused) {
      this.settings.setAssistantName(text.trim());
    }
  }
}
