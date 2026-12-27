/**
 * The base host's panel (req-938, req-945 B2): the head names the conversation and carries the back arrow, the chat
 * history and New chat; below it the plugins' strips (the door to the open document's chats), the target's pinned
 * strip, its thread with the answer cards above the composer, the one chat list, and the composer.
 */
import type { ConversationHostParts } from '../conversation-parts.service';
import type { ConversationPanelApi } from '../panel-api';
import { createChatList, type ChatList } from './chat-list';
import { mountComposer } from './composer';
import { ComposerTalk } from './composer-talk';
import { el, icon, type IconName } from './dom';
import type { DraftStore } from './drafts';
import { conversationKeyOn, type ChatPlace } from './place';
import { ScreenAnswers } from './screen-answer';
import { Strips } from './strips';
import { createTargetPinned } from './target-pinned';
import { createTargetThread } from './target-view';
import type { TargetController } from './targets';
import { MODEL_TARGET } from './targets-model';

export { conversationKeyOn } from './place';

export interface PanelHandle {
  /** Puts words into the composer, ready to send (a replayed question). */
  write(text: string): void;
  /** Presses the composer's microphone. */
  dictate(): void;
  cleanup(): void;
}

/** The dock frame's header parts the panel fills: the title, and the chat controls as its actions (req-400). */
export interface HeadParts {
  readonly title: HTMLElement;
  readonly actions: HTMLElement;
}

/** What the panel is mounted over. */
export interface PanelDeps {
  readonly api: ConversationPanelApi;
  readonly parts: ConversationHostParts;
  readonly targets: TargetController;
  readonly headParts: HeadParts;
  readonly drafts: DraftStore;
  readonly place: ChatPlace;
}

interface Head {
  render(listOpen: boolean): void;
}

function headButton(api: ConversationPanelApi, look: { readonly className: string; readonly icon: IconName; readonly label: string }, run: () => void): HTMLButtonElement {
  const button = el('button', look.className) as HTMLButtonElement;
  button.type = 'button';
  button.title = look.label;
  button.setAttribute('aria-label', look.label);
  button.appendChild(icon(look.icon));
  button.addEventListener('click', run);
  return button;
}

/** The head: who answers (the conversation's own words, the day's, or its name; req-813) and the three controls. */
function mountHead({ api, targets, headParts, place }: PanelDeps, list: ChatList): Head {
  // req-693 (concept D30): one step back to the chat he came from, wherever he moved to another chat on purpose.
  const back = headButton(api, { className: 'chat-back', icon: 'arrow-left', label: api.i18n.t('conversation.head.back') }, () => void place.back());
  const history = headButton(api, { className: 'chat-switch', icon: 'history', label: api.i18n.t('conversation.head.history') }, () => list.toggle());
  const fresh = headButton(api, { className: 'chat-new', icon: 'plus', label: api.i18n.t('conversation.head.new_chat') }, () => void place.fresh());
  const speaker = el('span', 'assistant-head-speaker');
  headParts.title.append(speaker);
  headParts.actions.append(back, history, fresh);
  const words = (): string => {
    const target = targets.active();
    if (target === null) {
      return api.i18n.t('conversation.title');
    }
    return target.head?.() ?? (target.dayTopic !== undefined ? api.i18n.t('conversation.head.on_day') : target.label);
  };
  return {
    render: (listOpen) => {
      const onTarget = targets.activeId() !== MODEL_TARGET;
      speaker.textContent = words();
      headParts.title.title = speaker.textContent;
      back.hidden = place.previous() === null;
      history.classList.toggle('on', listOpen);
      history.hidden = !onTarget || targets.active()?.history === undefined;
      fresh.hidden = !onTarget;
    },
  };
}

export function mountPanel(body: HTMLElement, deps: PanelDeps): PanelHandle {
  const { api, parts, targets, headParts, drafts, place } = deps;
  body.classList.add('assistant-panel');
  const answers = new ScreenAnswers(targets); // before the strips: it hears a change first
  const strips = new Strips(parts, targets, answers);
  const talk = new ComposerTalk(targets, parts.dialog);
  const tools = new Strips(parts, targets, answers, 'composer', talk);
  const chatList = createChatList(api, targets, { onToggle: () => render(), open: (wish) => void place.go(wish) });
  const head = mountHead(deps, chatList);
  // SDK 1.72 (req-364): the active target's own strip, pinned between the head and its thread.
  const pinned = createTargetPinned();
  // Review of req-943 (later change): the thread and its tray stand back while the chat list is open — their own rule.
  const thread = createTargetThread(api, targets, {
    thread: () => targets.activeId() !== MODEL_TARGET && !chatList.isOpen(),
    tray: () => !chatList.isOpen(),
  });
  // No conversation registered (no plugin that brings one, or its vault not set up): the panel says so.
  const none = el('div', 'conversation-host-none');
  none.appendChild(api.ui.state({ kind: 'empty', text: api.i18n.t('conversation.none') }));
  body.append(strips.node, pinned.node, thread.node, thread.tray, chatList.node, none);
  const composer = mountComposer(body, api, targets, { drafts, key: () => conversationKeyOn(targets), sent: () => place.sent(), left: () => answers.leave(), strips: tools.node, dictation: parts, talk });

  let lastActive = targets.activeId();
  const render = (): void => {
    if (targets.activeId() !== lastActive) {
      lastActive = targets.activeId();
      chatList.close();
    }
    const onTarget = targets.activeId() !== MODEL_TARGET;
    const listOpen = chatList.isOpen();
    // A conversation another program keeps, beside a general chat (SDK 1.174): `on-target` is the former's look.
    body.classList.toggle('on-target', targets.active()?.responder === undefined);
    // SDK 1.67: the owner is looking at the active target's thread — what it said so far is seen (the LED goes out).
    targets.lookedAt();
    head.render(listOpen);
    strips.show(!listOpen);
    none.hidden = onTarget;
    composer.render();
    thread.render();
    chatList.render();
    pinned.show(onTarget && !listOpen ? targets.active() : null);
  };
  render();
  const unsubTargets = targets.subscribe(render);
  const unsubParts = parts.onChange(render);

  return {
    dictate: () => composer.dictate(),
    write: (text) => {
      composer.setText(text);
      composer.focus();
    },
    cleanup: () => {
      unsubTargets();
      unsubParts();
      thread.destroy();
      headParts.title.replaceChildren();
      headParts.actions.replaceChildren();
      strips.destroy();
      tools.destroy();
      answers.destroy();
      pinned.destroy();
      composer.destroy();
    },
  };
}
