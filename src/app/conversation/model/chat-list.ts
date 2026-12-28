import { dayOfChat, type ModelChatPlace, type ConversationMeta } from '../../../../shared/conversation';

/** The chats of a document, of a thing, or begun on a day, in the list's order. */
export function chatsAt(chats: readonly ConversationMeta[], place: ModelChatPlace): readonly ConversationMeta[] {
  if ('about' in place) {
    return chats.filter(({ about }) => about === place.about);
  }
  return chats.filter((chat) => ('document' in place ? chat.document === place.document : dayOfChat(chat.id) === place.day));
}

/** The one list of chat notes every model conversation shows. */
export class ChatList {
  private chats: readonly ConversationMeta[] = [];
  private loaded = false;
  private broken = false;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly list: () => Promise<readonly ConversationMeta[]>) {}

  all(): readonly ConversationMeta[] {
    return this.chats;
  }

  /** The last listing failed: the list keeps what it had and says so, never "no chats". */
  failed(): boolean {
    return this.broken;
  }

  async refresh(): Promise<void> {
    this.loaded = true;
    try {
      this.chats = await this.list();
      this.broken = false;
    } catch {
      this.broken = true;
    }
    for (const listener of [...this.listeners]) {
      listener();
    }
  }

  /** The first one who looks loads it. */
  ensureLoaded(): void {
    if (!this.loaded) {
      void this.refresh();
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) {
        this.loaded = false; // nobody follows the vault any more: the next one reads anew
      }
    };
  }
}
