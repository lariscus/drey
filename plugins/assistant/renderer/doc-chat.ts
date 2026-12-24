/**
 * req-813: which of a document's chats the door and the bar's *Chat · n* open — the one last changed.
 * Pure: the summaries come from the state.
 */
import type { ChatSummary } from '../shared/chat-note';

export function latestDocChat(chats: readonly ChatSummary[]): ChatSummary | null {
  let best: ChatSummary | null = null;
  for (const chat of chats) {
    if (best === null || (chat.updated ?? '') > (best.updated ?? '')) {
      best = chat;
    }
  }
  return best;
}
