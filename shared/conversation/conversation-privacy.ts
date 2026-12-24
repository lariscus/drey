/**
 * Whether a conversation has read *Private* content (ADR-0141), as main tells the window (SDK 1.199, D-293): the
 * plugin that owns a conversation target answers it per chat, and the base keeps the draft of a chat off the disk
 * unless the answer is `open`.
 */

/**
 * `open`: it read nothing of a *Private* folder; `private`: it did, so it counts as private itself; `gone`: the chat no
 * longer exists; `unknown`: nobody can say now (no owner registered, an engine that does not answer, unread lists).
 */
export type ConversationPrivacy = 'open' | 'private' | 'gone' | 'unknown';

/** An answer as it crossed a boundary: anything but the four is `unknown`. */
export function parseConversationPrivacy(value: unknown): ConversationPrivacy {
  return value === 'open' || value === 'private' || value === 'gone' ? value : 'unknown';
}
