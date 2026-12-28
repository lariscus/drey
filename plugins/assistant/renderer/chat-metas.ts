import type { ConversationThreadMeta } from '../../../shared/plugin-api/renderer';
import type { ChatSummary } from '../shared/chat-note.js';
import { noteTitleOf, pathOfDocKey } from './work.js';

/** The open document, the key of the open thing, and what a thing is called; null: it is gone. */
export interface MetasOpen {
  readonly document: string | null;
  readonly thing: string | null;
  titleOf(thing: string): string | null;
  /** Something stands in the chat that he has not seen. */
  unread?(chat: string): boolean;
}

/** The chats as the one list draws them: those of the open document or thing under its title, the others with what they are about. */
export function chatMetas(chats: readonly ChatSummary[], open: MetasOpen): ConversationThreadMeta[] {
  return chats.map((chat) => {
    const meta = { id: chat.path, title: chat.title, updatedAt: chat.updated ?? '', ...(open.unread?.(chat.path) === true ? { pending: 1 } : {}) };
    const title = chat.note !== null ? noteTitleOf(pathOfDocKey(chat.note)) : chat.about === undefined ? null : open.titleOf(chat.about);
    if (title === null) {
      return { ...meta, about: '' };
    }
    return (chat.note !== null ? chat.note === open.document : chat.about === open.thing) ? { ...meta, about: '', group: title } : { ...meta, about: title };
  });
}
