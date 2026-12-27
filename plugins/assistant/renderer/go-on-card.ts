/** The one button below an answer that ended early, because its tool rounds were used up or the model failed: it goes on from there. */
import type { ConversationCard, ConversationCardContext, ConversationCardDrawn, ConversationCardRenderer, DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { cardData, type GoOnData } from './card-data.js';
import { el } from './dom.js';

/** The marker in the card's id after its answer's. */
export const GO_ON_CARD = '.go-on';
export const GO_ON_RENDERER = 'assistant.go-on';

export function goOnCard(id: string, error?: string): ConversationCard {
  const data: GoOnData = error === undefined ? {} : { error };
  return { id: `${id}${GO_ON_CARD}`, kind: 'card', text: '', asks: false, render: { renderer: GO_ON_RENDERER, data } };
}

export function goOnCardRenderer(api: Pick<DreyPluginApi, 'i18n' | 'ui'>, targets: readonly string[]): ConversationCardRenderer {
  /** The newest context of a drawn card, for its busy state. */
  const contexts = new Map<string, ConversationCardContext>();
  const draw = (card: ConversationCard, context: ConversationCardContext): ConversationCardDrawn => {
    contexts.set(card.id, context);
    const row = el('div', 'go-on');
    const button = el('button', 'target-card-btn') as HTMLButtonElement;
    button.type = 'button';
    button.append(api.ui.icon('play'), el('span', '', api.i18n.t('assistant.go_on.button')));
    button.disabled = context.busy();
    button.addEventListener('click', () => {
      button.disabled = true;
      void context.act('go-on').catch(() => undefined).finally(() => context.rerender());
    });
    const { error } = cardData('goOn', card);
    row.append(el('span', 'go-on-why', error === undefined ? api.i18n.t('assistant.go_on.why') : api.i18n.t('assistant.go_on.broke_off', { error })), button);
    const destroy = (): void => {
      if (contexts.get(card.id) === context) {
        contexts.delete(card.id);
      }
    };
    return { node: row, destroy };
  };
  return { id: GO_ON_RENDERER, targets, version: (card) => String(contexts.get(card.id)?.busy() ?? false), draw };
}
