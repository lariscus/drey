/**
 * The Assistant's own chat as the base host draws it (req-943, req-945, ADR-0133): its messages are the base's
 * (req-962, `ModelConversation.messages`); the adapter adds the notice and error lines as a `ConversationThread` and
 * its `live()` list, and `ModelChatActions` does what the chat's buttons and cards ask. `chat-target.ts` hands both to
 * the host as the target `assistant.chat`.
 */
import type { ConversationMessage, ConversationThread, DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { MODEL_ACTION } from '../../../shared/conversation';
import type { ChatAnswerMeta } from '../shared/chat-note.js';
import { MODEL_CHAT } from './card-renderers.js';
import { SAVE_ACTION, type ReportCards } from './report-card.js';
import type { AskOptions, AssistantState } from './state.js';
import { LEFT_CARD } from './left-card.js';
import { WEB_CARD } from './web-card.js';
import { NEWS_IPC } from '../shared/news.js';
import { GO_ON_CARD } from './go-on-card.js';
import { carries } from './chat-composer.js';
import type { PanelWork } from './work.js';

/** The chat's id in its own controller (`card-renderers.ts`, whose renderers name it): never the switcher's model id. */
export { MODEL_CHAT };

/** The adapter: the chat as a thread (its persisted turns, the notice and the error line) and its running turn. */
export interface ModelThread {
  /** The thread without the running turn, whose messages are `live()` (the base host adds them itself). */
  kept(): ConversationThread;
  live(): readonly ConversationMessage[];
}

/** `unplaced`: the chats could not be read, so no open chat does not mean a new one (D-293). */
export function createModelThread(api: DreyPluginApi, state: AssistantState, unplaced: () => boolean = () => false): ModelThread {
  const t = api.i18n.t.bind(api.i18n);
  const empty = (): string | undefined => (!api.llm.enabled() ? t('assistant.thread.empty_off') : carries(state) ? undefined : t('assistant.thread.empty'));
  const kept = (): ConversationThread => {
    const notice = state.notice();
    const error = state.error();
    const newChat = state.newChatToken();
    const hint = empty();
    return {
      id: state.activeChatPath(),
      ...(newChat === null ? {} : { newChat, ...(unplaced() ? { unread: true } : {}), ...boundTo(state.work()) }),
      title: '',
      messages: state.messages(),
      ...(hint === undefined ? {} : { empty: hint }),
      ...(notice !== null ? { notice } : {}),
      ...(error !== null ? { error: { title: error, lines: [] } } : {}),
    };
  };
  return { live: () => state.live(), kept };
}

/** What a new chat is bound to, for the host; a day's or a general one is bound to nothing. */
export const boundTo = (work: PanelWork | null): { readonly boundTo?: string } =>
  work === null || work.kind === 'day' ? {} : { boundTo: work.key };

/** An errand sent once more is still that errand; main looks again whether its line stands. */
const errandOf = (state: AssistantState, messageId: string): [Pick<AskOptions, 'errand'>?] => {
  const errand = state.errandOf(messageId);
  return errand === undefined ? [] : [{ errand }];
};

/** The question a Replay (or a Retry whose chat was left meanwhile) gives back, and the chat it came from. */
export type Restarted = (question: string, chat?: string) => void;

/** The one place the chat's buttons and cards act: Replay, Retry, Insert, the questions' Send, a comments line's open. */
export class ModelChatActions {
  constructor(
    private readonly api: Pick<DreyPluginApi, 'documents' | 'ui' | 'i18n' | 'backend'>,
    private readonly state: AssistantState,
    private readonly onRestarted: Restarted,
    private readonly reports: Pick<ReportCards, 'save'>,
  ) {}

  async actMessage(messageId: string, actionId: string): Promise<void> {
    const { api, state } = this;
    if (actionId === MODEL_ACTION.insert) {
      const message = state.messages().find((one) => one.id === messageId);
      if (message !== undefined) {
        await this.insert(message.text);
      }
      return;
    }
    if (actionId === SAVE_ACTION) {
      this.reports.save(messageId);
      return;
    }
    if (state.asking() || (actionId !== MODEL_ACTION.replay && actionId !== MODEL_ACTION.retry)) {
      return;
    }
    const hand = actionId === MODEL_ACTION.replay;
    if (hand || this.stillStands(messageId)) {
      await this.restart(messageId, hand);
    }
  }

  /** Into the open note, without a picture its note would fetch from the web. */
  private async insert(answer: string): Promise<void> {
    const text = await this.api.backend.invoke('chat:noteText', answer);
    if (typeof text !== 'string') {
      this.api.ui.toast({ text: this.api.i18n.t('assistant.loads_web'), kind: 'error' });
      return;
    }
    this.api.documents.insertAtCursor(text);
  }

  /** Takes the question of `messageId` and all after it out of the chat, and sends it again or (`hand`) gives it back. */
  private async restart(messageId: string, hand: boolean): Promise<void> {
    const { state } = this;
    const chat = state.activeChatPath();
    const errand = errandOf(state, messageId);
    const question = await state.restartFrom(messageId);
    if (chat !== null) {
      void this.api.backend.invoke(NEWS_IPC.cut, chat).catch(() => undefined); // what Pia said by herself below the question went too
    }
    if (question === null) {
      return;
    }
    if (hand || state.activeChatPath() !== chat) {
      this.onRestarted(question, chat ?? undefined); // a Retry too, once another chat was opened meanwhile: his words wait in the one they came from
    } else {
      await state.ask(question, ...errand);
    }
  }

  async act(cardId: string, actionId: string, value?: string): Promise<void> {
    const left = cardId.indexOf(LEFT_CARD);
    if (actionId === 'open' && left >= 0) {
      await this.openNote(cardId.slice(left + LEFT_CARD.length));
    } else if (actionId === 'reread') {
      await this.reread();
    } else if (actionId === 'web' && cardId.endsWith(WEB_CARD)) {
      await this.askWithWeb(cardId.slice(0, -WEB_CARD.length), value !== 'replace');
    } else if (actionId === 'go-on' && cardId.endsWith(GO_ON_CARD)) {
      await this.state.ask(this.api.i18n.t('assistant.go_on.button'), { goOn: true });
    } else if (actionId === 'answer' && value !== undefined && !this.state.asking()) {
      // req-810: the questions' Send goes the composer's way, the answers riding his turn.
      const { text, answers } = JSON.parse(value) as { text: string; answers: readonly ChatAnswerMeta[] };
      // Review of req-943: an ask that did not go out rejects, so the Send keeps what he ticked.
      if (!(await this.state.ask(text, { answers }))) {
        throw new Error('the answers were not sent');
      }
    }
  }

  /** A card changed the chat's note. While a turn runs the note is read again at its end anyway. */
  private async reread(): Promise<void> {
    const chat = this.state.activeChatPath();
    if (chat !== null && !this.state.asking()) {
      await this.state.openChat(chat);
    }
  }

  /**
   * The press below an answer that lacked the web. An answer that only read gives way, as with Retry; one that did
   * something stays, and the question goes out below it with the word that this is done.
   */
  private async askWithWeb(messageId: string, keep: boolean): Promise<void> {
    const { state } = this;
    if (state.asking() || !this.stillStands(messageId) || !(await state.turnWebOn())) {
      return;
    }
    if (!keep) {
      await this.restart(messageId, false);
      return;
    }
    const question = this.questionOf(messageId);
    if (question !== undefined) {
      await state.ask(question, { again: true, ...errandOf(state, messageId)[0] });
    }
  }

  /** His message that `messageId` answers, or is. */
  private questionOf(messageId: string): string | undefined {
    const messages = this.state.messages();
    const at = messages.findIndex((one) => one.id === messageId);
    return messages.slice(0, at + 1).reverse().find((one) => one.role === 'user')?.text;
  }

  /** False, and said, when the turn did an errand whose line is another one now: the answer stays, for nothing could take its place. */
  private stillStands(messageId: string): boolean {
    const { api, state } = this;
    const errand = state.errandOf(messageId);
    if (errand === undefined || api.documents.get(errand.path, { vaultId: errand.vaultId })?.buffer.split('\n').includes(errand.line) === true) {
      return true;
    }
    api.ui.toast({ text: api.i18n.t('assistant.errand.changed'), kind: 'error' });
    return false;
  }

  /** req-832: the note's cards stand beside its text or in it; opening the note (`<vault>:<path>`, or a path) shows them. */
  private async openNote(path: string): Promise<void> {
    const { documents } = this.api;
    const colon = path.indexOf(':');
    await (colon > 0 ? documents.open(path.slice(colon + 1), undefined, { vaultId: path.slice(0, colon) }) : documents.open(path));
  }
}
