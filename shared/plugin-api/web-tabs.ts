/**
 * The Assistant reads a page in a tab (SDK 1.246, ADR-0177), main side: the plugin that owns web tabs registers the one
 * reader (`ctx.webTabs.registerReader`), and the core sends it a page that plain reading (`web_fetch`) did not get. The
 * reader hands over what the browser shows, and nothing else: the core decides which sites are open, turns the page into
 * text and gives it to the model. Only the plugin with the id `browser` may register.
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

/** Why an address stays closed: it is none of the web, it is of this computer or its network, its name has no address. */
export type ClosedReason = 'no-web-address' | 'local' | 'no-address';

export type SiteRuling = { readonly pass: SitePass } | { readonly refused: string; readonly why: ClosedReason };

/** Asks the core's one decision about sites. */
export type SitesCheck = (address: string) => Promise<SiteRuling>;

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
  /** `thin`: almost no text came. `closed`: he closed the tab. */
  readonly state: 'opened' | 'waiting' | 'read' | 'thin' | 'skipped' | 'stopped' | 'closed' | 'failed';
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
  /** Forgets every sign-in and everything else the sites left in the Assistant's tabs, and closes them. */
  clear(): Promise<void>;
}

/** `ctx.webTabs`. */
export interface MainWebTabsApi {
  registerReader(make: (sites: SitesCheck) => WebTabReader): () => void;
  answer(needId: string, answer: WebTabAnswer): boolean;
}
