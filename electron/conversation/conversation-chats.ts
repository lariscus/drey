/**
 * The base serves the chat notes to the window (req-945, ADR-0133: the base owns every conversation and its store):
 * the list, one note, its truncation for a restart, and the annotations of the responder that owns it. Every id is
 * held to the chats folder by the store itself (`VaultChatNoteStore`), and a truncation writes through the same store
 * path the Assistant's `chat:truncate` used — announced, the note's own frontmatter patched, never added.
 */
import {
  parseChatAnnotations,
  type ChatAnnotations,
  type ChatCut,
  type ChatNoteConversation,
  type ChatNoteStore,
  type ConversationMeta,
  type ResponderImpl,
} from '../../shared/conversation';

/** How long the base waits for a responder's annotations before the chat stays without them. */
export const ANNOTATE_TIMEOUT_MS = 10_000;

export interface ConversationChatsPorts {
  readonly store: ChatNoteStore;
  /** Whether an id names a chat note inside the chats folder (the store's own check). */
  holds(id: string): Promise<boolean>;
  /** The responder registered under `id`, if any. */
  responder(id: string): ResponderImpl | undefined;
  log?(message: string): void;
}

export class ConversationChats {
  constructor(private readonly ports: ConversationChatsPorts) {}

  list(): Promise<ConversationMeta[]> {
    return this.ports.store.list();
  }

  read(id: string): Promise<ChatNoteConversation> {
    return this.ports.store.read(id);
  }

  /** D-313: only while the note from `turnIndex` on is still `shown`, turn for turn; else nothing is cut (`moved`). */
  truncate(id: string, turnIndex: number, shown: readonly string[]): Promise<ChatCut> {
    return this.ports.store.truncateFrom(id, turnIndex, shown);
  }

  /**
   * The annotations `responderId` adds to its chat note `id`; null when the id is no chat note of the chats folder
   * (refused before the responder is asked, without a log line), or when it adds none, fails, answers what does not
   * parse, or takes longer than {@link ANNOTATE_TIMEOUT_MS}. The note is not read for it: the responder keeps what it
   * adds apart from the note. Never rejects.
   */
  async annotations(responderId: string, id: string): Promise<ChatAnnotations | null> {
    const responder = this.ports.responder(responderId);
    if (responder?.annotations === undefined || !(await this.ports.holds(id).catch(() => false))) {
      return null;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), ANNOTATE_TIMEOUT_MS);
    });
    try {
      return parseChatAnnotations(await Promise.race([responder.annotations({ id }), late]));
    } catch (error) {
      this.ports.log?.(`annotations of ${id} by ${responderId} left out: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}
