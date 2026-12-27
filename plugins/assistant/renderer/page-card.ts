/**
 * The card of a page that waits for the owner while the answer runs (ADR-0177). Its buttons go to the plugin's main
 * side: the host runs no card's action before the turn is over. In a chat's note no card waits, for only a finished
 * turn is written.
 */
import type { MessageKey } from '../../../shared/i18n';
import type { ConversationCard, ConversationCardRenderer, DreyPluginApi, ModelRunningTurn } from '../../../shared/plugin-api/renderer';
import type { PageSend, WebTabNeedKind } from '../../../shared/plugin-api/web-tabs';
import { cardData, type PageCardData } from './card-data.js';
import { el } from './dom.js';

export const PAGE_RENDERER = 'assistant.page-needs-you';

const WORDS: Readonly<Record<Exclude<WebTabNeedKind, 'send'>, MessageKey>> = {
  check: 'assistant.page.check',
  'sign-in': 'assistant.page.sign_in',
  refused: 'assistant.page.refused',
  taken: 'assistant.page.taken',
  asked: 'assistant.page.asked',
  'signed-in': 'assistant.page.signed_in',
};

/** The card under the running turn's steps while a page waits; at most one does. */
export function liveCards({ id, tools }: ModelRunningTurn): readonly ConversationCard[] {
  const page = tools.filter((tool) => tool.state === 'running').at(-1)?.page;
  if (page?.state !== 'waiting' || page.need === undefined) {
    return [];
  }
  const data: PageCardData = { need: page.need.id, kind: page.need.kind, site: page.site, ...(page.need.send === undefined ? {} : { send: page.need.send }) };
  return [{ id: `${id}.page`, kind: 'card', text: page.site, asks: true, render: { renderer: PAGE_RENDERER, data } }];
}

type Translate = DreyPluginApi['i18n']['t'];

function sendTitle({ fields, button }: PageSend): MessageKey {
  return button === null ? 'assistant.page.fill' : fields.some((field) => field.typed) ? 'assistant.page.send' : 'assistant.page.press';
}

/** What would be typed, what the form holds besides, and the button. */
function sendRows(t: Translate, { fields, button }: PageSend): HTMLElement {
  const list = el('dl', 'page-send');
  const row = (label: string, value: string, given: boolean): void => {
    list.append(el('dt', '', label), el('dd', given ? 'page-send-given' : '', value));
  };
  for (const { label, value, typed } of fields) {
    row(label, typed && value !== '' ? value : value === '' ? t('assistant.page.stays_empty') : t('assistant.page.stays', { value }), typed && value !== '');
  }
  if (button !== null) {
    row(t('assistant.page.button'), button, true);
  }
  return list;
}

function bodyOf(t: Translate, { kind, send }: PageCardData): readonly HTMLElement[] {
  if (kind !== 'send' || send === undefined) {
    return kind === 'send' ? [] : [el('p', 'target-card-text', t(WORDS[kind]))];
  }
  const typed = send.fields.some((field) => field.typed);
  return [sendRows(t, send), ...(typed ? [el('p', 'target-card-text', t('assistant.page.nothing_typed'))] : [])];
}

const titleOf = ({ kind, send }: PageCardData): MessageKey => (send !== undefined ? sendTitle(send) : kind === 'signed-in' ? 'assistant.page.may_use' : 'assistant.page.title');

const answerWords = (kind: WebTabNeedKind, answer: 'skip' | 'continue'): MessageKey =>
  kind === 'send' ? (answer === 'continue' ? 'assistant.page.allow_once' : 'assistant.page.deny') : answer === 'continue' ? 'assistant.page.continue' : 'assistant.page.skip';

export function pageCardRenderer(api: Pick<DreyPluginApi, 'i18n' | 'backend'>, targets: readonly string[]): ConversationCardRenderer {
  const t = api.i18n.t.bind(api.i18n);
  const draw: ConversationCardRenderer['draw'] = (card) => {
    const data = cardData('page', card);
    const { need, kind, site } = data;
    const box = el('div', 'target-card target-card-rich page-needs-you');
    box.dataset['cardId'] = card.id;
    const title = el('div', 'target-card-title');
    title.append(el('b', '', t(titleOf(data))), el('span', 'page-needs-you-site', site));
    const actions = el('div', 'target-card-actions');
    const buttons = (['skip', 'continue'] as const).map((answer) => {
      const primary = answer === 'continue' ? ' primary' : '';
      const button = el('button', `target-card-btn${primary}`, t(answerWords(kind, answer))) as HTMLButtonElement;
      button.type = 'button';
      button.addEventListener('click', () => {
        buttons.forEach((one) => (one.disabled = true));
        void api.backend.invoke('chat:pageAnswer', { need, answer }).catch(() => buttons.forEach((one) => (one.disabled = false)));
      });
      return button;
    });
    actions.append(...buttons);
    box.append(title, ...bodyOf(t, data), actions);
    return { node: box };
  };
  return { id: PAGE_RENDERER, targets, draw };
}
