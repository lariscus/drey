/**
 * req-813: the door — a line above the conversation on screen that names the open document and its chats; one click
 * opens the one last changed (the chat never opens by itself, D3). A strip of the base host (SDK 1.174), so it stands
 * over Pia's day too; gone while a chat of that document is on screen.
 */
import type { ConversationStrip, DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { MODEL_CHAT } from './card-renderers.js';
import { latestDocChat } from './doc-chat.js';
import { el } from './dom.js';
import type { AssistantState } from './state.js';
import { noteTitleOf, pathOfDocKey } from './work.js';

export function doorStrip(api: Pick<DreyPluginApi, 'i18n'>, state: AssistantState, open: (path: string) => void): ConversationStrip {
  return (host, screen) => {
    const door = el('div', 'assistant-door');
    const name = el('span', 'assistant-door-name');
    const count = el('span', 'assistant-door-count');
    const button = el('button', 'assistant-door-open', api.i18n.t('assistant.door.open')) as HTMLButtonElement;
    button.type = 'button';
    button.addEventListener('click', () => {
      const chat = latestDocChat(state.docChats());
      if (chat !== null) {
        open(chat.path);
      }
    });
    door.append(name, count, button);
    host.appendChild(door);
    const render = (): void => {
      const own = state.docChats();
      const key = state.openDocKey();
      const onItsChat = screen.targetId() === MODEL_CHAT && own.some((chat) => chat.path === state.activeChatPath());
      door.hidden = own.length === 0 || key === null || onItsChat;
      if (!door.hidden && key !== null) {
        name.textContent = `${noteTitleOf(pathOfDocKey(key))}.md`;
        count.textContent = api.i18n.t('assistant.door.chats', { count: own.length });
      }
    };
    render();
    const offs = [state.subscribe(render), screen.onChange(render)];
    return () => {
      offs.forEach((off) => off());
      door.remove();
    };
  };
}
