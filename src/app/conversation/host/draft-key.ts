/** The conversation keys the drafts are kept by (req-585): the holder, then the chat's id, or the opening that has none yet. */

import type { ChatAt } from './target-controller';

/** The key part of a chat with no id: a new one, or one whose read did not name it yet. */
const NEW = 'new';

/**
 * The conversation on screen: the holder (`model` or a target id), then the chat's id; without one, what it is about and
 * `opening`, the number of the move that led there, so no two of them ever share a key.
 */
export function conversationKeyOf(holder: string, chatId: string | null, work: string, opening = 0): string {
  if (chatId !== null) {
    return `${holder}|${chatId}`;
  }
  const about = work.replaceAll('%', '%25').replaceAll('|', '%7C'); // a document's path may hold the separator
  return opening === 0 ? `${holder}|${NEW}|${about}` : `${holder}|${NEW}|${about}|${opening}`;
}

export const keyOfChat = (holder: string, chat: ChatAt): string => conversationKeyOf(holder, chat.id, chat.work, chat.no);

export const isNewKey = (key: string): boolean => key.split('|')[1] === NEW;
/** What the chat of a key without an id is about, as the key holds it. */
export const workOf = (key: string): string => key.split('|')[2] ?? '';
/** The number of the opening in a key without an id. */
export const openingOf = (key: string): number => Number(key.split('|')[3] ?? 0);
export const holderOf = (key: string): string => key.split('|')[0] ?? '';
/** The chat's id in the key of a chat that has one. */
export const chatIdOf = (key: string): string => key.slice(holderOf(key).length + 1);

/**
 * req-945 B2: the conversation a turn sent from `from` landed in: the chat whose id the target reported for it (a
 * new chat's first turn names its new chat), else `from` itself.
 */
export function landedKey(from: string, chatId: string | null): string {
  return chatId === null ? from : conversationKeyOf(holderOf(from), chatId, '');
}
