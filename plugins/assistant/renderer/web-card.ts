/**
 * The one button below an answer that lacked the web: it turns the globe on and asks again, or leads to the settings
 * while no web search is set up. What it says follows the settings, so it is right again when the owner comes back.
 */
import type { ConversationCard, ConversationCardContext, ConversationCardDrawn, ConversationCardRenderer, DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { ChatNoteTurn } from '../shared/chat-note.js';
import type { AssistantShared } from './assistant-shared.js';
import { cardData } from './card-data.js';
import { el } from './dom.js';

/** The marker in the card's id after its answer's. */
export const WEB_CARD = '.web';
export const WEB_RENDERER = 'assistant.needs-web';

/** The tools that change nothing. Any other call counts as a change, so a new tool can never be run twice unnoticed. */
const READS: ReadonlySet<string> = new Set([
  'vault_list', 'vault_search', 'vault_read', 'vault_look', 'vault_drawing', 'vault_comments', 'tasks_list', 'template_list', 'template_read',
  'repo_list', 'repo_grep', 'repo_read', 'git_log', 'journal_read', 'question', 'needs_web', 'web_picture', 'open',
]);

/** Whether the answer did more than read: then it stays when the question goes out again, and nothing is done twice. */
export function didSomething({ tool, meta }: Pick<ChatNoteTurn, 'tool' | 'meta'>): boolean {
  return meta.build !== undefined || meta.view !== undefined || tool.some((entry) => entry.kind === 'edit' || entry.kind === 'written' || entry.kind === 'report' || entry.kind === 'card' || (entry.kind === 'call' && !READS.has(entry.name)));
}

export function webCard(id: string, turn: ChatNoteTurn): ConversationCard {
  return { id: `${id}${WEB_CARD}`, kind: 'card', text: '', asks: false, render: { renderer: WEB_RENDERER, data: { keep: didSomething(turn) } } };
}

export type WebSwitch = Pick<AssistantShared, 'searchReady' | 'refreshWeb' | 'subscribe'>;

export function webCardRenderer(api: DreyPluginApi, targets: readonly string[], web: WebSwitch): ConversationCardRenderer {
  /** The newest context of a drawn card, for its busy state. */
  const contexts = new Map<string, ConversationCardContext>();
  const draw = (card: ConversationCard, context: ConversationCardContext): ConversationCardDrawn => {
    const { keep } = cardData('web', card);
    const ready = web.searchReady();
    contexts.set(card.id, context);
    const button = el('button', 'target-card-btn needs-web') as HTMLButtonElement;
    button.type = 'button';
    button.append(api.ui.icon('globe'), el('span', '', api.i18n.t(ready ? 'assistant.web.ask_again' : 'assistant.web.set_up')));
    button.disabled = ready && context.busy();
    button.addEventListener('click', () => {
      if (ready) {
        button.disabled = true;
        void context.act('web', keep ? 'keep' : 'replace').catch(() => undefined).finally(() => context.rerender());
      } else {
        void api.commands.run('settings.open', { category: 'web' });
      }
    });
    const off = web.subscribe(() => {
      if (web.searchReady() !== ready) {
        context.rerender();
      }
    });
    void web.refreshWeb();
    const destroy = (): void => {
      off();
      if (contexts.get(card.id) === context) {
        contexts.delete(card.id);
      }
    };
    return { node: button, destroy };
  };
  return { id: WEB_RENDERER, targets, version: (card) => `${web.searchReady()}:${contexts.get(card.id)?.busy() ?? false}`, draw };
}
