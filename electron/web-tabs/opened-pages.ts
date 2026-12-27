/**
 * What the pages the Assistant opened show and say, by chat: only a picture that stands on one of them is fetched, and an
 * author or a licence is written only when one of them says it. In memory; after a restart the page is opened again.
 */
import { contentOf, type PageContent } from '../../packages/web-tools/src/index';

const MOST_CHATS = 20;
/** Of one chat. */
const MOST_PAGES = 20;

const whole = (address: unknown): string | null => {
  if (typeof address !== 'string' || !URL.canParse(address.trim())) {
    return null;
  }
  const url = new URL(address.trim());
  url.hash = '';
  return url.href;
};

/** Sets `key` as the last one used, and forgets the first beyond `most`. */
export function remember<T>(all: Map<string, T>, key: string, value: T, most: number): void {
  all.delete(key);
  all.set(key, value);
  if (all.size > most) {
    all.delete(all.keys().next().value!);
  }
}

interface Opened {
  readonly content: PageContent;
  /** Every address that led to it. */
  readonly asked: ReadonlySet<string>;
}

export class OpenedPages {
  private readonly chats = new Map<string, Map<string, Opened>>();

  /** `asked`: the address the page was asked for under, which can have led elsewhere. */
  add(chat: string, page: { readonly address: string; readonly html: string }, asked: unknown): void {
    const pages = this.chats.get(chat) ?? new Map<string, Opened>();
    remember(this.chats, chat, pages, MOST_CHATS);
    const [at, from] = [whole(page.address), whole(asked)];
    if (at !== null) {
      remember(pages, at, { content: contentOf(page.html, page.address), asked: new Set([...(pages.get(at)?.asked ?? []), ...(from === null ? [] : [from])]) }, MOST_PAGES);
    }
  }

  of(chat: string, address: unknown): PageContent | null {
    const asked = whole(address);
    const pages = this.chats.get(chat);
    if (asked === null || pages === undefined) {
      return null;
    }
    // The last one: an address may lead somewhere else today.
    return ([...pages.values()].reverse().find((page) => page.asked.has(asked)) ?? pages.get(asked))?.content ?? null;
  }
}
