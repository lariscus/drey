/** What Pia said by herself already, by workspace and ability, and the chats with something of it the owner has not seen, by vault. Kept over a restart. */
import type { MainPluginContext } from '../../../shared/plugin-api';

const KEY = 'news';

interface Books {
  readonly told: Record<string, readonly string[]>;
  readonly unread: Record<string, readonly string[]>;
  /** The chats in which he asked for something that brings an answer later. */
  readonly asked: Record<string, readonly string[]>;
  /** What he ordered in his chats and has no answer over all of it yet, by workspace (`own-answers.ts`). */
  readonly orders: Record<string, readonly string[]>;
}

/** Only lists of words: the file may have been written by anybody. */
function listsOf(value: unknown): Record<string, readonly string[]> {
  const entries = typeof value === 'object' && value !== null ? Object.entries(value) : [];
  return Object.fromEntries(entries.flatMap(([key, list]) => (Array.isArray(list) ? [[key, list.filter((one) => typeof one === 'string')]] : [])));
}

export class NewsBooks {
  private read: Promise<Books> | null = null;

  constructor(private readonly config: Pick<MainPluginContext['config'], 'get' | 'set'>) {}

  async list(book: keyof Books, key: string): Promise<readonly string[]> {
    return (await this.books())[book][key] ?? [];
  }

  /** The keys of a book that hold something. */
  async keys(book: keyof Books): Promise<readonly string[]> {
    return Object.keys((await this.books())[book]);
  }

  /** Holds in memory at once; rejects where the file did not take it. */
  async set(book: keyof Books, key: string, list: readonly string[]): Promise<void> {
    const books = await this.books();
    if (list.length === 0) {
      delete books[book][key];
    } else {
      books[book][key] = list;
    }
    await this.config.set(KEY, books);
  }

  private books(): Promise<Books> {
    return (this.read ??= this.config.get<Partial<Books>>(KEY).then((kept) => ({ told: listsOf(kept?.told), unread: listsOf(kept?.unread), asked: listsOf(kept?.asked), orders: listsOf(kept?.orders) })));
  }
}
