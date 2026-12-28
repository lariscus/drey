/** What main and the window say to each other of what Pia said by herself (`main/plugin-news.ts`, `renderer/unread-chats.ts`). */

export const NEWS_IPC = { unread: 'news:unread', seen: 'news:seen', typing: 'news:typing', cut: 'news:cut' } as const;

/** Pushed with a {@link NewsTold}. */
export const NEWS_TOLD = 'news:told';

export interface NewsTold {
  readonly chat: string;
  /** It is the chat of the day, not that of a thing. */
  readonly day: boolean;
}
