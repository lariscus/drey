import { Injectable } from '@angular/core';
import {
  parseChatAnnotations,
  type ChatAnnotations,
  type ChatCut,
  type ChatNoteConversation,
  type ConversationMeta,
} from '../../../shared/conversation';

/** The IPC the service needs; `window.dreyApi` in the app, a fake in specs. */
export interface ConversationChatsBackend {
  conversationChatsList(): Promise<ConversationMeta[]>;
  conversationChatsRead(id: string): Promise<ChatNoteConversation>;
  conversationChatsTruncate(id: string, turnIndex: number, shown: readonly string[]): Promise<ChatCut>;
  conversationChatsAnnotations(responderId: string, id: string): Promise<ChatAnnotations | null>;
}

/**
 * The base's chat notes in the renderer (req-945, ADR-0133): main serves the list, one note, its truncation and the
 * owning responder's annotations; this is the one path a window reads them by (the Assistant's own `chat:*` for them
 * are gone). The annotations are asked apart from the read, so a chat is drawn at once and gains them when they come.
 */
@Injectable({ providedIn: 'root' })
export class ConversationChatsService {
  private backendValue: ConversationChatsBackend | null = null;

  /** Specs hand a fake; the app reads `window.dreyApi` on first use. */
  useBackend(backend: ConversationChatsBackend): void {
    this.backendValue = backend;
  }

  list(): Promise<ConversationMeta[]> {
    return this.backend().conversationChatsList();
  }

  read(id: string): Promise<ChatNoteConversation> {
    return this.backend().conversationChatsRead(id);
  }

  /** D-313: cuts from `turnIndex` only while the note from there on is still `shown`; `moved` = nothing was cut. */
  truncate(id: string, turnIndex: number, shown: readonly string[]): Promise<ChatCut> {
    return this.backend().conversationChatsTruncate(id, turnIndex, shown);
  }

  /** What `responderId` adds to its chat note `id`, parsed again here; null when nothing or when it fails. */
  async annotations(responderId: string, id: string): Promise<ChatAnnotations | null> {
    try {
      return parseChatAnnotations(await this.backend().conversationChatsAnnotations(responderId, id));
    } catch {
      return null;
    }
  }

  private backend(): ConversationChatsBackend {
    this.backendValue ??= window.dreyApi;
    return this.backendValue;
  }
}
