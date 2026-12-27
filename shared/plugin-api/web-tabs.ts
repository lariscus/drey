/**
 * The Assistant reads a page in a tab (SDK 1.246, ADR-0177), main side: the plugin that owns web tabs registers the one
 * reader (`ctx.webTabs.registerReader`), and the core sends it a page that plain reading (`web_fetch`) did not get. The
 * reader hands over what the browser shows, and nothing else: the core decides which sites are open, turns the page into
 * text and gives it to the model. Only the plugin with the id `browser` may register.
 *
 * The same reader lists the pages the owner has open himself and hands over the text of one, for a pass of the core's:
 * the core asks before and after, and only then the text goes on.
 */

declare const checked: unique symbol;

/**
 * That a site may be opened, with the addresses its name was checked with: whoever connects takes one of these and looks
 * nothing up again. Only the core's one decision about sites makes one, so what demands a pass cannot be called without.
 */
export interface SitePass {
  readonly [checked]: true;
  readonly url: string;
  readonly addresses: readonly string[];
}

declare const tabChecked: unique symbol;

/** That a page the owner has open may be read or pointed at. It opens nothing: only a {@link SitePass} does. */
export interface TabPass {
  readonly [tabChecked]: true;
  readonly url: string;
}

/**
 * Why an address stays closed: it is none of the web, it is of this computer or its network, its name has no address,
 * the owner's list names it, that list cannot be used and so closes everything, or it is a page of Drey itself.
 */
export type ClosedReason = 'no-web-address' | 'local' | 'no-address' | 'blocked' | 'list' | 'drey';

/** `line`: with `list`, the line that is no site. */
export interface SiteRefusal {
  readonly refused: string;
  readonly why: ClosedReason;
  readonly line?: number;
}

export type SiteRuling = { readonly pass: SitePass } | SiteRefusal;
export type TabRuling = { readonly pass: TabPass } | SiteRefusal;

/** Asks the core's one decision about sites. */
export type SitesCheck = (address: string) => Promise<SiteRuling>;

/** Asks the same decision about a page the owner has open himself: his own apps on this computer are open to it. */
export type TabsCheck = (address: string) => Promise<TabRuling>;

/**
 * Why a page waits for the owner: it asks whether he is a person, it asks him to sign in, the site refused it, he used
 * the page himself, the model says that it cannot go on, or he may be signed in there and has not said yet that this
 * conversation may use that.
 */
export type WebTabNeedKind = 'check' | 'sign-in' | 'refused' | 'taken' | 'asked' | 'signed-in';

export interface WebTabNeed {
  readonly id: string;
  readonly kind: WebTabNeedKind;
}

/** What the owner said to a page that waits for him. */
export type WebTabAnswer = 'continue' | 'skip';

/** Why plain reading was not enough: almost no text came, the site refused, or nobody answered. */
export type PlainResult = 'no-text' | 'refused' | 'no-answer';

/** The page a call works on, as the chat shows it. The address carries nothing from behind `?` or `#`. */
export interface WebTabPage {
  readonly site: string;
  readonly address: string;
  readonly title: string;
  /** `thin`: almost no text came. `closed`: he closed the tab. `no-list`: the owner's list of blocked sites cannot be used. */
  readonly state: 'opened' | 'waiting' | 'read' | 'thin' | 'skipped' | 'stopped' | 'closed' | 'failed' | 'listed' | 'no-list';
  /** A tab the owner opened himself, or the list of them (`listed`). Such a page says its site and no address. */
  readonly own?: true;
  /** With `listed`: how many tabs. */
  readonly count?: number;
  /** With `no-list`, where the owner's list of blocked sites closes everything: its line that is no site. */
  readonly line?: number;
  /** What plain reading came to before; absent where the model asked for the owner. */
  readonly plain?: PlainResult;
  /** Why it waits, or waited last. */
  readonly need?: WebTabNeed;
  /** With `read`: when, and how many lines. */
  readonly at?: string;
  readonly lines?: number;
}

/** `MainChatOptions.webTabs`: the conversation a call belongs to, and who hears of its page. */
export interface WebTabChat {
  /** The same for every call of one conversation: it reads one page at a time, and in its own tab. */
  readonly chat: string;
  page(page: WebTabPage): void;
  /**
   * What the owner typed in this conversation, and nothing else that stands in his turns. Once one of his own tabs was
   * read, an address in it is one of the few that may be opened.
   */
  typed(): readonly string[];
}

/** A page the owner has open. */
export interface OwnTab {
  readonly id: string;
  /** Where the browser says the tab is. */
  readonly url: string;
  readonly title: string;
}

/** Its text, with the address the page itself stood at while the text was taken. */
export interface OwnTabText {
  readonly url: string;
  readonly title: string;
  readonly html: string;
}

export interface WebTabOrder {
  readonly chat: string;
  /** Null: the page the conversation's tab shows, for a model that cannot go on there. */
  readonly pass: SitePass | null;
  /** Before the page loads, with an empty title, and again when it is there. */
  opened(page: { readonly url: string; readonly title: string }): void;
  /** Null: it waits no more. */
  waits(need: WebTabNeed | null): void;
}

export type WebTabRead =
  | { readonly kind: 'page'; readonly url: string; readonly title: string; readonly html: string }
  | { readonly kind: 'skipped' | 'stopped' | 'closed' }
  | { readonly kind: 'no-tab' }
  | { readonly kind: 'failed'; readonly reason: string };

export interface WebTabReader {
  /** Rejects only when `signal` ends it. Waiting for the owner has no limit. */
  read(order: WebTabOrder, signal: AbortSignal): Promise<WebTabRead>;
  /** False: nothing waits under this id any more. */
  answer(needId: string, answer: WebTabAnswer): boolean;
  /** The pages the owner has open and that are loaded, error pages left out. */
  ownTabs(): readonly OwnTab[];
  /** The visible text, without frames, fields and the addresses of links. Null: the tab went elsewhere, or is gone. */
  readOwn(id: string, pass: TabPass): Promise<OwnTabText | null>;
  /** Forgets every sign-in and everything else the sites left in the Assistant's tabs, and closes them. */
  clear(): Promise<void>;
}

/** `ctx.webTabs`. */
export interface MainWebTabsApi {
  registerReader(make: (sites: SitesCheck, tabs: TabsCheck) => WebTabReader): () => void;
  answer(needId: string, answer: WebTabAnswer): boolean;
}
