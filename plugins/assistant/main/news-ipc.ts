import { NEWS_IPC } from '../shared/news.js';
import type { PluginNews } from './plugin-news';

type Handle = (channel: string, run: (payload: unknown) => unknown) => void;

export function handleNews(handle: Handle, news: PluginNews): void {
  const withChat = (run: (chat: string) => unknown) => (payload: unknown) => (typeof payload === 'string' && payload !== '' ? run(payload) : undefined);
  handle(NEWS_IPC.unread, () => news.unread());
  handle(NEWS_IPC.seen, withChat((chat) => news.seen(chat)));
  handle(NEWS_IPC.typing, withChat((chat) => news.typing(chat)));
  handle(NEWS_IPC.cut, withChat((chat) => news.cut(chat)));
}
