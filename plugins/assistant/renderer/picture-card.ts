/**
 * The card of a picture of the web that waits for the owner before it goes into a note (ADR-0190): the picture, and all
 * that is written with it. It lives as long as its call does, like the card of a waiting page.
 */
import type { WaitingPicture } from '../../../shared/conversation';
import type { MessageKey } from '../../../shared/i18n';
import type { ConversationCard, ConversationCardRenderer, DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { cardData } from './card-data.js';
import { el } from './dom.js';

export const PICTURE_RENDERER = 'assistant.insert-picture';

export const pictureCard = (turn: string, data: WaitingPicture): ConversationCard => ({
  id: `${turn}.picture`,
  kind: 'card',
  text: data.caption,
  asks: true,
  render: { renderer: PICTURE_RENDERER, data },
});

function image(address: string, caption: string): HTMLImageElement {
  const node = el('img', 'insert-picture-image') as HTMLImageElement;
  node.src = address;
  node.alt = caption;
  return node;
}

export function pictureCardRenderer(api: Pick<DreyPluginApi, 'i18n' | 'backend' | 'links'>, targets: readonly string[]): ConversationCardRenderer {
  const t = api.i18n.t.bind(api.i18n);
  const link = (site: string, page: string): HTMLElement => {
    const node = el('button', 'insert-picture-link', site) as HTMLButtonElement;
    node.type = 'button';
    node.title = page;
    node.addEventListener('click', () => void api.links.openExternal(page));
    return node;
  };
  const facts = ({ site, page, author, licence, fetched, note, heading }: WaitingPicture): HTMLElement => {
    const list = el('dl', 'insert-picture-facts');
    const file = note.slice(note.lastIndexOf('/') + 1);
    const into = el('span', '', heading === undefined ? file : t('assistant.picture.into_heading', { note: file, heading }));
    into.title = note;
    const rows: readonly (readonly [MessageKey, HTMLElement | string | undefined])[] = [
      ['assistant.picture.from', link(site, page)],
      ['assistant.picture.by', author],
      ['assistant.picture.licence', licence === undefined ? t('assistant.picture.licence_none') : t('assistant.picture.licence_said', { licence })],
      ['assistant.picture.fetched', fetched],
      ['assistant.picture.into', into],
    ];
    for (const [name, value] of rows) {
      if (value !== undefined) {
        const said = el('dd', '');
        said.append(value);
        list.append(el('dt', '', t(name)), said);
      }
    }
    return list;
  };
  const answers = (id: string): HTMLElement => {
    const actions = el('div', 'target-card-actions');
    const buttons = [true, false].map((insert) => {
      const button = el('button', `target-card-btn${insert ? ' primary' : ''}`, t(insert ? 'assistant.picture.insert' : 'assistant.picture.cancel')) as HTMLButtonElement;
      button.type = 'button';
      button.addEventListener('click', () => {
        buttons.forEach((one) => (one.disabled = true));
        void api.backend.invoke('chat:pictureAnswer', { id, insert }).catch(() => buttons.forEach((one) => (one.disabled = false)));
      });
      return button;
    });
    actions.append(...buttons);
    return actions;
  };
  return {
    id: PICTURE_RENDERER,
    targets,
    draw: (card) => {
      const data = cardData('picture', card);
      const box = el('div', 'target-card target-card-rich insert-picture');
      box.dataset['cardId'] = card.id;
      const title = el('div', 'target-card-title');
      title.append(el('b', '', t('assistant.picture.title')));
      box.append(title, image(data.picture, data.caption), el('p', 'insert-picture-caption', data.caption), facts(data), answers(data.id));
      return { node: box };
    },
  };
}
