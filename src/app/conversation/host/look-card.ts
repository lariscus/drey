import { inject } from '@angular/core';
import type { ConversationCard, ConversationCardRenderer } from '../../../../shared/plugin-api/renderer';
import { I18nService } from '../../i18n';
import { createIconElement } from '../../icons/icon';
import { CardRenderersService } from '../card-renderers.service';
import { CHOOSE_MODEL } from './composer-model';
import { el } from './dom';
import type { Translate } from './tool-steps';

/** The base's box for a file that was not sent to the model. */
export const LOOK_CARD = 'core.not-sent';

/** Why a file was not sent: the model sees no pictures, or may not read private folders. */
export type LookCardData = { readonly why: 'blind'; readonly file: string; readonly model: string } | { readonly why: 'private'; readonly file: string };

function dataOf(card: ConversationCard): LookCardData {
  const data = card.render?.data as { readonly why?: unknown; readonly file?: unknown; readonly model?: unknown } | undefined;
  if (typeof data?.file !== 'string' || !(data.why === 'private' || (data.why === 'blind' && typeof data.model === 'string'))) {
    throw new Error(`card "${card.id}" names no file that was kept back`);
  }
  return data as LookCardData;
}

/** The box that says a file was not sent, and why; where another model could see it, with the way to one. */
export function lookCard(t: Translate): ConversationCardRenderer {
  return {
    id: LOOK_CARD,
    draw: (card) => {
      const data = dataOf(card);
      const node = el('div', 'not-sent');
      const body = el('div', 'not-sent-body');
      const file = data.why === 'blind' ? (data.file.split('/').pop() ?? data.file) : data.file;
      const words = el('p', 'not-sent-words', data.why === 'blind' ? t('conversation.not_sent.blind', { model: data.model, file }) : t('conversation.not_sent.private', { file }));
      words.title = data.file;
      body.append(words);
      if (data.why === 'blind') {
        const choose = el('button', 'target-card-btn', t('conversation.not_sent.choose'));
        choose.type = 'button';
        choose.addEventListener('click', () => choose.dispatchEvent(new CustomEvent(CHOOSE_MODEL, { bubbles: true })));
        body.append(choose);
      }
      node.append(createIconElement(data.why === 'blind' ? 'eye-off' : 'lock'), body);
      return { node };
    },
  };
}

/** Draws those boxes in the chats. Run once at the start. */
export function registerLookCard(): void {
  const i18n = inject(I18nService);
  inject(CardRenderersService).register('core', lookCard((key, params) => i18n.t(key, params)));
}
