import type { ConversationThreadMeta } from '../../../shared/plugin-api/renderer';
import type { ChatSummary } from '../shared/chat-note.js';
import { noteTitleOf, pathOfDocKey } from './work.js';

/** The chats as the one list draws them: the open document's under its title, the others with the note they are about. */
export function chatMetas(chats: readonly ChatSummary[], openKey: string | null): ConversationThreadMeta[] {
  return chats.map((chat) => {
    const meta = { id: chat.path, title: chat.title, updatedAt: chat.updated ?? '' };
    if (chat.note === null) {
      return { ...meta, about: '' };
    }
    const title = noteTitleOf(pathOfDocKey(chat.note));
    return chat.note === openKey ? { ...meta, about: '', group: title } : { ...meta, about: title };
  });
}
