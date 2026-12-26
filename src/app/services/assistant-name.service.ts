import { Injectable, effect, inject, untracked } from '@angular/core';
import { rememberCompanionNames } from '../../../shared/review';
import { CONVERSATION_PANEL } from '../conversation';
import { WidgetRegistryService } from '../dock';
import { I18nService } from '../i18n';
import { ConversationTargetsService } from '../plugin-host';
import { SettingsService } from './settings.service';

/** Puts the name the owner gave the assistant in force in the window, and has the panel say a changed one at once. */
@Injectable({ providedIn: 'root' })
export class AssistantNameService {
  private readonly settings = inject(SettingsService);
  private readonly i18n = inject(I18nService);
  private readonly widgets = inject(WidgetRegistryService);
  private readonly targets = inject(ConversationTargetsService);

  constructor() {
    effect(() => {
      const chosen = this.settings.config()?.assistant;
      if (chosen !== undefined) {
        rememberCompanionNames([chosen.name, ...chosen.formerNames].filter((name) => name !== ''));
        untracked(() => this.i18n.setOwnerNames({ pia: chosen.name }));
      }
    });
    effect(() => {
      this.i18n.names();
      untracked(() => {
        this.widgets.setTitle(CONVERSATION_PANEL, this.i18n.t('conversation.title'));
        this.targets.refresh();
      });
    });
  }
}
