/**
 * The store port (ADR-0133, req-877): where a conversation's turns are kept. The base's
 * chat-note store implements it over the chats folder (ADR-0048); a plugin's store (Pia's sessions in the
 * tickets vault) will register one with req-882. Kept small on purpose — `setTitle` came with req-874's title service,
 * `setChoice` arrives with req-880's model menu, when its first caller does.
 */
import type { ConversationMeta, NewConversation, StoredConversation, StoredTurn } from './conversation';

export interface ConversationStore<TTurn extends StoredTurn = StoredTurn, TInit extends NewConversation = NewConversation> {
  /** The store's id (`chat-notes` for the base's chat-note store). */
  readonly id: string;
  /** Every conversation the store keeps, the most recently active first. */
  list(): Promise<ConversationMeta[]>;
  /** One conversation; rejects when the store has none under `id`. */
  read(id: string): Promise<StoredConversation<TTurn>>;
  /** Starts a conversation and keeps it at once; resolves to its id. */
  create(init: TInit): Promise<string>;
  /** Adds one turn at the end — one write per call, never interleaved with another write to the same conversation. */
  append(id: string, turn: TTurn): Promise<void>;
  /**
   * Renames the conversation (req-874) in the same per-conversation write queue as `append`, so a title write never
   * reverts a turn that landed meanwhile. With `ifTitle`, writes only while the stored title still reads exactly that
   * (the check runs inside the queue): a title the owner set by hand is never overwritten. Resolves whether it wrote.
   */
  setTitle(id: string, title: string, options?: SetTitleOptions): Promise<boolean>;
}

/** The condition of a title write. */
export interface SetTitleOptions {
  /** Write only while the conversation's title is still this one. */
  readonly ifTitle?: string;
}
