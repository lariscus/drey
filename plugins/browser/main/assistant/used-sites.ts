/**
 * On which sites the owner did something himself in the Assistant's tabs, so that he may be signed in there: he typed or
 * pressed in one, or pressed Continue at a card. No program can tell a sign-in from another visit for sure, so both count, and he is
 * asked once too often rather than once too little. What is asked for holds for one conversation, until Drey ends.
 *
 * A sign-in at `login.ferries.example` often holds for `www.ferries.example` too. Which names belong together say the
 * cookies the browser would send: it accepts none for a name that is not the site's own.
 */

export interface SiteCookie {
  readonly domain?: string;
  readonly hostOnly?: boolean;
}

export interface UsedSitesStore {
  get(): Promise<unknown>;
  set(sites: readonly string[]): Promise<void>;
}

/** The name of a web address, without what can hold a key; null for any other address. */
function hostOf(address: string): string | null {
  const url = URL.canParse(address) ? new URL(address) : null;
  return url !== null && /^https?:$/.test(url.protocol) ? url.hostname : null;
}

const namesIn = (stored: unknown): string[] => (Array.isArray(stored) ? stored.filter((name): name is string => typeof name === 'string') : []);

export class UsedSites {
  /** Rejects when the list cannot be read: then every site is asked about. */
  private readonly known: Promise<Set<string>>;
  private readonly allowed = new Map<string, Set<string>>();

  constructor(
    private readonly store: UsedSitesStore,
    private readonly cookiesOf: (address: string) => Promise<readonly SiteCookie[]>,
  ) {
    this.known = store.get().then((stored) => new Set(namesIn(stored)));
    this.known.catch(() => undefined);
  }

  /** He did something there. `chat`: at the card of this conversation, which needs no second question then. */
  async used(address: string, chat: string | null): Promise<void> {
    const host = hostOf(address);
    if (host === null) {
      return;
    }
    if (chat !== null) {
      this.allowIn(chat, [host]);
    }
    const known = await this.known.catch(() => null);
    if (known !== null && !known.has(host)) {
      known.add(host);
      await this.store.set([...known]).catch(() => undefined); // it still holds until Drey ends
    }
  }

  /** Whether he may be signed in there, whatever he allowed. */
  async isHis(address: string): Promise<boolean> {
    const host = hostOf(address);
    return host !== null && (await this.namesFor(host, address).then((names) => names.length > 0, () => true));
  }

  /** Whether this conversation has to ask before it uses the site. */
  async mustAsk(chat: string, address: string): Promise<boolean> {
    const host = hostOf(address);
    if (host === null) {
      return false;
    }
    const allowed = this.allowed.get(chat);
    const names = await this.namesFor(host, address).catch(() => [host]);
    return names.length > 0 && !names.some((name) => allowed?.has(name));
  }

  async allow(chat: string, address: string): Promise<void> {
    const host = hostOf(address);
    if (host !== null) {
      this.allowIn(chat, [host, ...(await this.namesFor(host, address).catch(() => []))]);
    }
  }

  async clear(): Promise<void> {
    this.allowed.clear();
    (await this.known.catch(() => null))?.clear();
    await this.store.set([]);
  }

  /** The sites he used whose sign-in `address` would get. */
  private async namesFor(host: string, address: string): Promise<string[]> {
    const known = await this.known;
    if (known.size === 0) {
      return [];
    }
    const shared = (await this.cookiesOf(address)).filter(({ hostOnly }) => hostOnly !== true).map(({ domain = '' }) => domain.replace(/^\./, ''));
    return [...known].filter((name) => name === host || shared.some((domain) => name === domain || name.endsWith(`.${domain}`)));
  }

  private allowIn(chat: string, hosts: readonly string[]): void {
    this.allowed.set(chat, new Set([...(this.allowed.get(chat) ?? []), ...hosts]));
  }
}
