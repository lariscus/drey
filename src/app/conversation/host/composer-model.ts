/**
 * The composer's model button (req-880): the menu of the responder on screen, read from the base. Hidden while no
 * responder is on screen or it has no menu; a read that answers late after another one is dropped.
 * Split from `composer.ts` (review of req-945 B1: the composer stays under its size limit).
 */
import type { ConversationRef, ModelChoice } from '../../../../shared/plugin-api/renderer';
import type { ConversationPanelApi } from '../panel-api';
import { el, icon } from './dom';
import { modelLabel, openModelMenu } from './model-menu';

/** Who answers on screen: the responder's id (empty: none), its name, and the conversation. */
export interface ResponderOnScreen {
  readonly id: string;
  readonly name: string;
  readonly conversation: ConversationRef;
}

export interface ModelButton {
  readonly node: HTMLButtonElement;
  /** Reads the menu of the responder on screen and names it on the button. */
  show(): void;
  destroy(): void;
}

/** `hold`: told as the menu opens; what it answers is called when the menu is gone. */
export function mountModelButton(api: ConversationPanelApi, onScreen: () => ResponderOnScreen, hold: () => () => void): ModelButton {
  const button = el('button', 'model-btn') as HTMLButtonElement;
  const name = el('span', 'model-name', '…');
  button.append(name, icon('chevron-down'));
  button.type = 'button';
  button.title = api.i18n.t('conversation.composer.model_button');
  button.setAttribute('aria-label', button.title);
  let read = 0;
  const show = (): void => {
    const mine = ++read;
    const on = onScreen();
    if (on.id === '') {
      button.hidden = true;
      return;
    }
    void api.conversations.models(on.id, on.conversation).then(
      (models) => {
        if (mine !== read) {
          return;
        }
        button.hidden = models === null;
        name.textContent = models === null ? '' : modelLabel(api, on.name, models);
      },
      () => undefined,
    );
  };
  button.addEventListener('click', () => {
    const on = onScreen();
    const host = { name: on.name, choose: (choice: ModelChoice) => api.conversations.choose(on.id, on.conversation, choice), picked: show };
    void api.conversations.models(on.id, on.conversation).then((kept) => {
      const menu = openModelMenu(api, button, { ...host, closed: hold() }, kept);
      void api.conversations.models(on.id, on.conversation, { fresh: true }).then((fresh) => fresh !== null && menu.update(fresh), () => undefined);
    }, () => undefined);
  });
  const stopWatch = api.llm.onCapabilitiesChanged(show);
  return { node: button, show, destroy: stopWatch };
}
