import { DEFAULT_RESPONDER_ID } from '../../../../shared/conversation';
import type { ModelConversation, ModelConversationSpec } from '../../../../shared/plugin-api/renderer';
import type { ConversationChatsService } from '../conversation-chats.service';
import type { ConversationTurnsService } from '../conversation-turns.service';
import { ChatList } from './chat-list';
import { BaseModelConversation } from './model-conversation';
import type { ModelConversationPorts } from './model-conversation-ports';

export interface ModelConversationsDeps extends Pick<ModelConversationPorts, 'llmEnabled' | 't'> {
  readonly chats: Pick<ConversationChatsService, 'list' | 'read' | 'truncate' | 'annotations'>;
  readonly turns: Pick<ConversationTurnsService, 'start' | 'onLanded'>;
}

/**
 * Who gets a conversation over the base's chat notes (`api.conversations.openModelConversation`, req-962): the plugin
 * of the default responder, for that responder. Every chat note is its; none names another responder, so a second
 * plugin's conversation would open the Assistant's chats. One list of the chats for all of them.
 */
export class ModelConversations {
  private readonly list: ChatList;
  /** Who hears of a restart: the conversations themselves. */
  private readonly cut = new Set<(chat: string, by: string) => void>();

  constructor(private readonly deps: ModelConversationsDeps) {
    this.list = new ChatList(() => deps.chats.list());
  }

  /** `disposed`: it let go by itself, so its owner forgets it. */
  open(pluginId: string, spec: ModelConversationSpec, disposed?: () => void): ModelConversation {
    const { chats, turns, llmEnabled, t } = this.deps;
    const { responder } = spec;
    if (responder !== DEFAULT_RESPONDER_ID || pluginId !== DEFAULT_RESPONDER_ID) {
      throw new Error(`"${pluginId}" may not open the chat notes for "${responder}": they are the default responder's`); // i18n-ignore: a fault of the plugin
    }
    return new BaseModelConversation(spec, {
      list: this.list,
      read: (chat) => chats.read(chat),
      truncate: async (chat, turnIndex, shown, by) => {
        const cut = await chats.truncate(chat, turnIndex, shown);
        if (cut === 'cut') {
          [...this.cut].forEach((listener) => listener(chat, by));
        }
        return cut;
      },
      annotations: (chat) => chats.annotations(responder, chat),
      // To the responder in main, never to a target of that name.
      start: (turn, sink) => turns.start(responder, turn, sink, { targets: [] }),
      onWritten: (listener) => {
        this.cut.add(listener);
        const off = turns.onLanded((chat) => listener(chat));
        return () => {
          this.cut.delete(listener);
          off();
        };
      },
      ...(disposed === undefined ? {} : { disposed }),
      llmEnabled,
      t,
    });
  }
}
