/**
 * The card of a page that waits for the owner while the answer runs (ADR-0177). Its buttons go to the plugin's main
 * side: the host runs no card's action before the turn is over. In a chat's note no card waits, for only a finished
 * turn is written.
 */
import type { MessageKey } from '../../../shared/i18n';
import type { ConversationCard, ConversationCardRenderer, DreyPluginApi, ModelRunningTurn } from '../../../shared/plugin-api/renderer';
import type { PageBeside, PageSend, WebTabNeedKind } from '../../../shared/plugin-api/web-tabs';
import { cardData, type PageCardData } from './card-data.js';
import { el } from './dom.js';
import { pictureCard } from './picture-card.js';
import { ownAppTick, releaseRows, releaseTitle } from './release-card.js';

export const PAGE_RENDERER = 'assistant.page-needs-you';

const WORDS: Readonly<Record<Exclude<WebTabNeedKind, 'send' | 'release'>, MessageKey>> = {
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
  const data: PageCardData = { need: page.need.id, kind: page.need.kind, site: page.site, ...(page.need.send === undefined ? {} : { send: page.need.send }), ...(page.need.release === undefined ? {} : { release: page.need.release }) };
  return [{ id: `${id}.page`, kind: 'card', text: page.site, asks: true, render: { renderer: PAGE_RENDERER, data } }];
}

type Translate = DreyPluginApi['i18n']['t'];

function sendTitle({ fields, button, opens }: PageSend): MessageKey {
  return opens !== undefined ? 'assistant.page.open' : button === null ? 'assistant.page.fill' : fields.some((field) => field.typed) ? 'assistant.page.send' : 'assistant.page.press';
}

/** What the form sends that is no field to see, a line each; only the page's own marks fold away. */
function alsoList(t: Translate, also: readonly PageBeside[]): HTMLElement {
  const lineOf = ({ label, value, ticked }: PageBeside): HTMLElement => el('div', '', ticked === true ? t('assistant.page.ticked', { label: nameOf(t, label) }) : `${nameOf(t, label)}: ${value}`);
  const box = el('dd', 'page-send-given');
  box.append(...also.filter(({ mark }) => mark !== true).map(lineOf));
  const marks = also.filter(({ mark }) => mark === true);
  if (marks.length > 0) {
    const fold = el('details', 'page-send-rest');
    fold.append(el('summary', '', t('assistant.page.hidden', { count: marks.length })), ...marks.map(lineOf));
    box.append(fold);
  }
  return box;
}

const nameOf = (t: Translate, label: string): string => (label === '' ? t('assistant.page.no_name') : label);

function valueOf(t: Translate, { value, typed }: PageSend['fields'][number]): string {
  return typed ? value || t('assistant.page.cleared') : value === '' ? t('assistant.page.stays_empty') : t('assistant.page.stays', { value });
}

/** What would be typed, what the form holds and sends besides, the button, and where it goes. */
function sendRows(t: Translate, { fields, button, buttonName, also, to, opens }: PageSend): HTMLElement {
  const list = el('dl', 'page-send');
  const row = (label: string, value: string, given: boolean): void => {
    list.append(el('dt', '', label), el('dd', given ? 'page-send-given' : '', value));
  };
  if (opens !== undefined) {
    if (opens.label !== undefined) {
      row(t('assistant.page.link'), opens.label, true);
    }
    row(t('assistant.page.address'), opens.address, true);
  }
  for (const field of fields) {
    row(nameOf(t, field.label), valueOf(t, field), field.typed);
  }
  if (also !== undefined) {
    list.append(el('dt', '', t('assistant.page.also')), alsoList(t, also));
  }
  if (button !== null) {
    row(t('assistant.page.button'), buttonName === undefined ? nameOf(t, button) : t('assistant.page.button_named', { button, name: buttonName }), true);
  }
  if (to !== undefined) {
    row(t('assistant.page.goes_to'), to, true);
  }
  return list;
}

/** A form longer than the card is allowed only once its end was in sight. */
function onlyOnceSeen(t: Translate, list: HTMLElement, allow: HTMLButtonElement): void {
  if (typeof ResizeObserver === 'undefined') {
    return;
  }
  allow.disabled = true;
  allow.title = t('assistant.page.see_all');
  const look = (): void => {
    if (list.clientHeight === 0 || list.scrollTop + list.clientHeight < list.scrollHeight - 1) {
      return;
    }
    seen.disconnect();
    list.removeEventListener('scroll', look);
    allow.disabled = false;
    allow.title = '';
  };
  const seen = new ResizeObserver(look);
  seen.observe(list);
  list.addEventListener('scroll', look);
}

function bodyOf(t: Translate, { kind, send, release }: PageCardData): readonly HTMLElement[] {
  if (release !== undefined) {
    return [releaseRows(t, release)];
  }
  if (kind === 'send' || kind === 'release') {
    return send === undefined ? [] : sendBody(t, send);
  }
  return [el('p', 'target-card-text', t(WORDS[kind]))];
}

function sendBody(t: Translate, send: PageSend): readonly HTMLElement[] {
  const typed = send.fields.some((field) => field.typed);
  return [sendRows(t, send), ...(typed ? [el('p', 'target-card-text', t('assistant.page.nothing_typed'))] : [])];
}

const titleOf = ({ kind, send, release }: PageCardData): MessageKey => (release !== undefined ? releaseTitle(release) : send !== undefined ? sendTitle(send) : kind === 'signed-in' ? 'assistant.page.may_use' : 'assistant.page.title');

const answerWords = ({ kind, release }: PageCardData, answer: 'skip' | 'continue'): MessageKey =>
  release !== undefined ? (answer === 'skip' ? 'assistant.page.deny' : release.port === undefined ? 'assistant.release.allow' : 'assistant.release.allow_app') : kind === 'send' ? (answer === 'continue' ? 'assistant.page.allow_once' : 'assistant.page.deny') : answer === 'continue' ? 'assistant.page.continue' : 'assistant.page.skip';

export function pageCardRenderer(api: Pick<DreyPluginApi, 'i18n' | 'backend'>, targets: readonly string[]): ConversationCardRenderer {
  const t = api.i18n.t.bind(api.i18n);
  const draw: ConversationCardRenderer['draw'] = (card) => {
    const data = cardData('page', card);
    const { need, site } = data;
    const box = el('div', 'target-card target-card-rich page-needs-you');
    box.dataset['cardId'] = card.id;
    const title = el('div', 'target-card-title');
    title.append(el('b', '', t(titleOf(data))), el('span', 'page-needs-you-site', site));
    const tick = data.release?.network === true ? ownAppTick(t) : null;
    const actions = el('div', 'target-card-actions');
    const buttons = (['skip', 'continue'] as const).map((answer) => {
      const primary = answer === 'continue' ? ' primary' : '';
      const button = el('button', `target-card-btn${primary}`, t(answerWords(data, answer))) as HTMLButtonElement;
      button.type = 'button';
      button.addEventListener('click', () => {
        buttons.forEach((one) => (one.disabled = true));
        if (tick !== null) {
          tick.input.disabled = true;
        }
        void api.backend.invoke('chat:pageAnswer', { need, answer: answer === 'continue' && tick?.input.checked === true ? 'own-app' : answer }).catch(() => buttons.forEach((one) => (one.disabled = false)));
      });
      return button;
    });
    actions.append(...buttons);
    const body = bodyOf(t, data);
    box.append(title, ...body, ...(tick === null ? [] : [tick.node]), actions);
    tick?.input.addEventListener('change', () => {
      // The card says what the tick means before he allows it.
      const release = { ...data.release!, own: tick.input.checked };
      title.querySelector('b')!.textContent = t(releaseTitle(release));
      body[0]!.replaceChildren(...releaseRows(t, release).childNodes);
      onlyOnceSeen(t, body[0]!, buttons[1]!);
      buttons[1]!.textContent = t(release.own ? 'assistant.release.allow_app' : 'assistant.release.allow');
    });
    if (data.send !== undefined || data.release !== undefined) {
      body[0]!.tabIndex = 0; // the arrow keys scroll it
      onlyOnceSeen(t, body[0]!, buttons[1]!);
    }
    return { node: box };
  };
  return { id: PAGE_RENDERER, targets, draw };
}
