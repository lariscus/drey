/**
 * The card of a page that waits for the owner while the answer runs (ADR-0177). Its buttons go to the plugin's main
 * side: the host runs no card's action before the turn is over. In a chat's note no card waits, for only a finished
 * turn is written.
 */
import type { MessageKey } from '../../../shared/i18n';
import type { ConversationCard, ConversationCardRenderer, DreyPluginApi, ModelRunningTurn } from '../../../shared/plugin-api/renderer';
import type { WebTabNeedKind } from '../../../shared/plugin-api/web-tabs';
import { cardData, type PageCardData } from './card-data.js';
import { el } from './dom.js';
import { pictureCard } from './picture-card.js';

export const PAGE_RENDERER = 'assistant.page-needs-you';

const WORDS: Readonly<Record<WebTabNeedKind, MessageKey>> = {
  check: 'assistant.page.check',
  'sign-in': 'assistant.page.sign_in',
  refused: 'assistant.page.refused',
  taken: 'assistant.page.taken',
  asked: 'assistant.page.asked',
  'signed-in': 'assistant.page.signed_in',
};

/** The card under the running turn's steps while a page or a picture waits; at most one does. */
export function liveCards({ id, tools }: ModelRunningTurn): readonly ConversationCard[] {
  const running = tools.filter((tool) => tool.state === 'running').at(-1);
  if (running?.picture !== undefined) {
    return [pictureCard(id, running.picture)];
  }
  const page = running?.page;
  if (page?.state !== 'waiting' || page.need === undefined) {
    return [];
  }
  const data: PageCardData = { need: page.need.id, kind: page.need.kind, site: page.site };
  return [{ id: `${id}.page`, kind: 'card', text: page.site, asks: true, render: { renderer: PAGE_RENDERER, data } }];
}

export function pageCardRenderer(api: Pick<DreyPluginApi, 'i18n' | 'backend'>, targets: readonly string[]): ConversationCardRenderer {
  const t = api.i18n.t.bind(api.i18n);
  const draw: ConversationCardRenderer['draw'] = (card) => {
    const { need, kind, site } = cardData('page', card);
    const box = el('div', 'target-card target-card-rich page-needs-you');
    box.dataset['cardId'] = card.id;
    const title = el('div', 'target-card-title');
    title.append(el('b', '', t(kind === 'signed-in' ? 'assistant.page.may_use' : 'assistant.page.title')), el('span', 'page-needs-you-site', site));
    const actions = el('div', 'target-card-actions');
    const buttons = (['skip', 'continue'] as const).map((answer) => {
      const primary = answer === 'continue' ? ' primary' : '';
      const button = el('button', `target-card-btn${primary}`, t(answer === 'continue' ? 'assistant.page.continue' : 'assistant.page.skip')) as HTMLButtonElement;
      button.type = 'button';
      button.addEventListener('click', () => {
        buttons.forEach((one) => (one.disabled = true));
        void api.backend.invoke('chat:pageAnswer', { need, answer }).catch(() => buttons.forEach((one) => (one.disabled = false)));
      });
      return button;
    });
    actions.append(...buttons);
    box.append(title, el('p', 'target-card-text', t(WORDS[kind])), actions);
    return { node: box };
  };
  return { id: PAGE_RENDERER, targets, draw };
}
