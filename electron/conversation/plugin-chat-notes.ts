/**
 * Review of D-312: which chat-note store a plugin's main side gets as `ctx.conversations.chatNotes`. Every chat note
 * belongs to the default responder (a note does not name its responder; ADR-0133, req-962), so only that responder's
 * plugin gets the base's store. Any other plugin gets one that refuses every call: it writes into a chat through a
 * turn on the responder (`startTurn`, judged in main), never through the store. A guest of a responder is no
 * exception: its turn is run, and written, by the responder.
 */
import { CHAT_NOTE_STORE_ID, DEFAULT_RESPONDER_ID, type ChatNoteStore } from '../../shared/conversation';

/** The base's store for the default responder's plugin; a refusing one for every other plugin. */
export function chatNotesFor(pluginId: string, store: ChatNoteStore): ChatNoteStore {
  return pluginId === DEFAULT_RESPONDER_ID ? store : refusingChatNotes(pluginId);
}

function refusingChatNotes(pluginId: string): ChatNoteStore {
  const refuse = (): Promise<never> =>
    Promise.reject(new Error(`"${pluginId}" has no chat notes: they are the default responder's ("${DEFAULT_RESPONDER_ID}"); write into a chat through a turn on its responder`));
  return {
    id: CHAT_NOTE_STORE_ID,
    list: refuse,
    read: refuse,
    create: refuse,
    append: refuse,
    appendEditOutcome: refuse,
    truncateFrom: refuse,
    discardNew: refuse,
    markPrivate: refuse,
    markForeign: refuse,
    settleReport: refuse,
    setCard: refuse,
    setMemory: refuse,
    setTitle: refuse,
  };
}
