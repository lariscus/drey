/** What a tool may see of a registered document (ADR-0163): never a word the user has not sent. */
import type { CommentDocument, DocumentMessage, DocumentThread } from './types';

/** A message of the user's counts as unsent until the plugin says otherwise; so does one by a writer Drey does not know. */
export function isVisible(message: DocumentMessage): boolean {
  return message.by === 'program' || message.by === 'plugin' || (message.by === 'owner' && message.sent === true);
}

/** The thread without its unsent messages; null when it was begun by one, for then its passage is unsent too. */
function visibleThread(thread: DocumentThread): DocumentThread | null {
  const [first] = thread.messages;
  return first === undefined || !isVisible(first) ? null : { ...thread, messages: thread.messages.filter(isVisible) };
}

export function visibleDocument(document: CommentDocument): CommentDocument {
  return { ...document, threads: document.threads.flatMap((thread) => visibleThread(thread) ?? []) };
}
