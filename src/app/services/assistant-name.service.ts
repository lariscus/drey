import { Injectable, effect, inject, untracked } from '@angular/core';
import { assistantNameBeside } from '../../../shared/app-config';
import { rememberCompanionNames } from '../../../shared/review';
import { CONVERSATION_PANEL } from '../conversation';
import { WidgetRegistryService } from '../dock';
import { I18nService } from '../i18n';
import { ConversationTargetsService } from '../plugin-host';
import { CommentAuthorService } from './comment-author.service';
import { SettingsService } from './settings.service';

/** Puts the name the owner gave the assistant in force in the window, and has the panel say a changed one at once. */
@Injectable({ providedIn: 'root' })
export class AssistantNameService {
  private readonly settings = inject(SettingsService);
  private readonly owner = inject(CommentAuthorService);
  private readonly i18n = inject(I18nService);
  private readonly widgets = inject(WidgetRegistryService);
  private readonly targets = inject(ConversationTargetsService);

  constructor() {
    effect(() => {
      const chosen = this.settings.config()?.assistant;
      const owner = this.owner.name();
      if (chosen !== undefined && owner !== null) {
        rememberCompanionNames([chosen.name, ...chosen.formerNames], owner);
        untracked(() => this.i18n.setOwnerNames({ pia: assistantNameBeside(owner, chosen) }));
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
