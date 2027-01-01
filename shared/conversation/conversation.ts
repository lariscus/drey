/**
 * The conversation model the base owns (ADR-0133, req-877): a conversation's stored turns and what a turn
 * cost. Plain data, no IO — a store keeps it (`conversation-store.ts`), the chat-note store in the chats folder
 * (ADR-0048). Responders, the turn's live messages and cards join with req-878.
 */

/**
 * What one answered turn cost in tokens (req-349), as the provider reported it: fresh input, output and — where
 * the provider has a cache — what was read from and written to it. Absent on the turn of a provider that
 * reported nothing; never zeros standing in for "unknown".
 */
export interface TurnUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  cacheCreationTokens?: number;
  /** Requests the turn made (one per round of the tool loop). */
  rounds?: number;
  /** The window of the model, where an agent program with a session of its own answered and named it. */
  contextWindow?: number;
}

/** One conversation in a list: enough to name it, sort it and find the document it belongs to. */
export interface ConversationMeta {
  readonly id: string;
  readonly title: string;
  /** Last activity as a local ISO stamp (`2026-09-13T14:32:00`); null when the store does not know. */
  readonly updated: string | null;
  /** The document it is bound to, as the app's doc key (`vaultId::relativePath`); absent when unbound. */
  readonly document?: string;
  /** SDK 1.268: the thing of an ability it belongs to (`thing-key.ts`); absent: none. */
  readonly about?: string;
}

/** The part of a stored turn every store keeps; a store's own turn type extends it. */
export interface StoredTurn {
  readonly role: 'user' | 'assistant';
  /** Local ISO stamp of the turn, or null when it carries none. */
  readonly at: string | null;
  readonly text: string;
}

/** A conversation as read back from its store: what lists show of it, and its turns in order. */
export interface StoredConversation<TTurn extends StoredTurn = StoredTurn> {
  readonly meta: ConversationMeta;
  readonly turns: readonly TTurn[];
}

/** What a new conversation starts from. */
export interface NewConversation {
  /** The first message: the conversation is named after its first line until a title is set. */
  readonly text: string;
  readonly model?: string | null;
  /** The document to bind it to (a doc key); absent or null = unbound. */
  readonly document?: string | null;
  /** SDK 1.268: the thing of an ability it belongs to; absent or null: none. */
  readonly about?: string | null;
}
