/** The chats in which Pia said something by herself that he has not seen (ADR-0214): the panel's light and the list's count. */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { Listeners } from './listeners.js';
import { NEWS_IPC, NEWS_TOLD, type NewsTold } from '../shared/news.js';

/** How often main hears that he is writing: well within the time it holds a chat for him. */
const TYPING_EVERY_MS = 2_000;

export class UnreadChats {
  private chats: ReadonlySet<string> = new Set();
  private typed: { readonly chat: string | null; readonly at: number } | null = null;
  private readonly changed = new Listeners<[]>();

  constructor(
    private readonly backend: Pick<DreyPluginApi['backend'], 'invoke' | 'on'>,
    private readonly ports: {
      /** Every chat of the workspace in front. */
      readonly known: () => readonly { readonly path: string }[];
      /** Main wrote into a chat. */
      readonly told: (news: NewsTold) => Promise<void>;
    },
  ) {
    backend.on(NEWS_TOLD, (data) => {
      const news = data as NewsTold;
      void ports.told(news).then(() => this.read());
    });
  }

  async read(): Promise<void> {
    const chats = (await this.backend.invoke(NEWS_IPC.unread).catch(() => null)) as readonly string[] | null;
    if (chats !== null && (chats.length !== this.chats.size || chats.some((chat) => !this.chats.has(chat)))) {
      this.chats = new Set(chats);
      this.changed.fire();
    }
  }

  onChange(listener: () => void): () => void {
    return this.changed.add(listener);
  }

  has(chat: string): boolean {
    return this.chats.has(chat);
  }

  /** A chat that is gone calls nobody. */
  any(): boolean {
    return this.chats.size > 0 && this.ports.known().some(({ path }) => this.chats.has(path));
  }

  /** He looks at the chat. */
  seen(chat: string | null): void {
    if (chat !== null && this.chats.has(chat)) {
      this.chats = new Set([...this.chats].filter((one) => one !== chat));
      this.changed.fire();
      void this.backend.invoke(NEWS_IPC.seen, chat).catch(() => undefined);
    }
  }

  /** `null`: the chat has no note yet, or its first answer is on its way. */
  typing(chat: string | null): void {
    if (this.typed?.chat !== chat || Date.now() - this.typed.at > TYPING_EVERY_MS) {
      this.typed = { chat, at: Date.now() };
      void this.backend.invoke(NEWS_IPC.typing, chat).catch(() => undefined);
    }
  }
}
