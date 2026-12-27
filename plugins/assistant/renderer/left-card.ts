/** The line under an answer for what it left beside a note: the note's name and `2 proposals, 1 question`; a click opens it. */
import type { ConversationCard, ConversationCardRenderer, DreyPluginApi, ModelTurn } from '../../../shared/plugin-api/renderer';
import { cardData } from './card-data.js';
import { fileNameOf, leftBeside } from './comment-count.js';
import { el } from './dom.js';

/** The marker in the card's id before the note's path (`act(id, 'open')` opens it). */
export const LEFT_CARD = '.cm.';
export const LEFT_RENDERER = 'assistant.left-beside';

/** One line per note the answer left something on. */
export function leftCards({ id, turn }: ModelTurn): ConversationCard[] {
  return leftBeside(turn.tool).map((left) => ({ id: `${id}${LEFT_CARD}${left.path}`, kind: 'card', text: '', asks: false, render: { renderer: LEFT_RENDERER, data: left } }));
}

/** Looks as the base's line for a note the answer changed. */
export function leftCardRenderer(api: DreyPluginApi, targets: readonly string[]): ConversationCardRenderer {
  const { t } = api.i18n;
  return {
    id: LEFT_RENDERER,
    targets,
    draw: (card, context) => {
      const left = cardData('left', card);
      const what = (['proposals', 'questions', 'comments'] as const).filter((kind) => left[kind] > 0).map((kind) => t(`assistant.thread.left.${kind}`, { count: left[kind] }));
      const node = el('div', 'changed-note');
      const open = el('button', 'changed-note-open') as HTMLButtonElement;
      open.type = 'button';
      open.title = `${t('assistant.thread.left.open')}: ${left.path}`;
      open.append(api.ui.icon('message-square'), el('span', 'changed-note-name', fileNameOf(left.path)), el('span', 'changed-note-count', what.join(', ')));
      open.addEventListener('click', () => void context.act('open').catch(() => undefined));
      node.append(open);
      return { node };
    },
  };
}
