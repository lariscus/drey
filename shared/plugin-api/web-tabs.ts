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
 * nothing up again. Without an address only the proxy of the network knows the name, and only it may be asked. Only the core's one decision about sites makes one, so what demands a pass cannot be called without.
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

declare const released: unique symbol;

/**
 * That the Assistant may use a page the owner has open (SDK 1.260, ADR-0193). Only the core makes one, from his press on
 * a card. Whoever types, presses or opens something in his tab needs one and looks at it before every single step.
 */
export interface TabRelease {
  readonly [released]: true;
  readonly chat: string;
  /** The origin it holds for. */
  readonly site: string;
  /** An app of his own: everything there goes without a question. */
  readonly app: boolean;
  /** The one tab it holds for. Null: every tab that stands at `site`. */
  readonly tab: string | null;
  readonly over: AbortSignal;
  end(): void;
}

/** What the card of a release says. */
export interface TabReleaseAsk {
  readonly title: string;
  /** The model's own sentence. */
  readonly reason: string;
  /** An app on this computer, with its port: the release lets it do everything there. */
  readonly port?: number;
  /** An address in his network: he may say on the card that it is his own app. */
  readonly network?: true;
}

/** Asks the core's one decision about sites. */
export type SitesCheck = (address: string) => Promise<SiteRuling>;

/** Asks the same decision about a page the owner has open himself: his own apps on this computer are open to it. */
export type TabsCheck = (address: string) => Promise<TabRuling>;

/**
 * Why a page waits for the owner: it asks whether he is a person, it asks him to sign in, the site refused it, he used
 * the page himself, the model says that it cannot go on, he may be signed in there and has not said yet that this
 * conversation may use that, something is to be typed or pressed there (`send`), or it is a page of his own that the
 * Assistant wants to use (`release`).
 */
export type WebTabNeedKind = 'check' | 'sign-in' | 'refused' | 'taken' | 'asked' | 'signed-in' | 'send' | 'release';

/** Something a form sends that is no field to see. `ticked`: a box; else `value` is what is sent. `mark`: it says nothing to a person, and a long one is cut. */
export interface PageBeside {
  readonly label: string;
  readonly value: string;
  readonly ticked?: true;
  readonly mark?: true;
}

/** What would be typed and pressed, before anything of it is (SDK 1.255, ADR-0189). */
export interface PageSend {
  /** Every field of the form. `typed`: the Assistant fills it in; else `value` is what stands there now, '' for nothing. */
  readonly fields: readonly { readonly label: string; readonly value: string; readonly typed: boolean }[];
  /** The button that would be pressed, as the page shows it. */
  readonly button: string | null;
  /** What the button calls itself, where it shows something else. */
  readonly buttonName?: string;
  /** Where the form goes, when that is not the site of the page. */
  readonly to?: string;
  /** A page that would be opened, with nothing typed or pressed. `label`: the words of the link, where one leads there. */
  readonly opens?: { readonly address: string; readonly label?: string };
  /** What the form sends besides those fields. */
  readonly also?: readonly PageBeside[];
}

/** A field, button or link of a page, as a model sees it. Of what stands in a field a model is told little. */
export interface PageControl {
  readonly id: string;
  readonly kind: 'text' | 'search' | 'date' | 'number' | 'choice' | 'tick' | 'button' | 'link';
  readonly label: string;
  readonly now?: string;
  /** Something stands in it that is not told. */
  readonly filled?: true;
  readonly options?: readonly string[];
  /** The page does not let it be used now. */
  readonly off?: true;
}

export interface UnaskedSearches {
  /** Whether the owner wrote these words himself, in this order. */
  own(words: string): boolean;
  /** Takes one of the few that his message allows, with what it fills in; false: they are used up, or it holds too many digits he did not write. */
  take(values: readonly string[]): boolean;
}

export interface WebTabUse {
  readonly fill: readonly { readonly control: string; readonly value: string }[];
  readonly press: string | null;
  /** Whether a search may go out unasked; null: the owner is asked about everything. */
  readonly free: UnaskedSearches | null;
}

/** Why something was not done. */
export type PageFault =
  | 'nothing' | 'no-control' | 'no-field' | 'no-button' | 'secret' | 'off'
  | 'gone' | 'covered' | 'missed' | 'no-option' | 'bad-value' | 'not-taken'
  | 'changed' | 'held' | 'taken' | 'twice' | 'unseen' | 'too-long'
  | 'elsewhere' | 'one-thing' | 'not-opened';

/** What was done in a page, in the order it was. */
export interface PageDid {
  readonly filled: { readonly label: string; readonly value: string }[];
  pressed?: string;
  /** The words of the link that was opened, or the address. */
  opened?: string;
  fault?: { readonly why: PageFault; readonly at?: string };
}

export interface WebTabNeed {
  readonly id: string;
  readonly kind: WebTabNeedKind;
  /** With `send`. */
  readonly send?: PageSend;
  /** With `release`. */
  readonly release?: TabReleaseAsk;
}

/** What the owner said to a page that waits for him; to `send`, `skip` is his no. `own-app`: a yes to a release, with the tick that it is his own app. */
export type WebTabAnswer = 'continue' | 'skip' | 'own-app';

/** Why plain reading was not enough: almost no text came, the site refused, or nobody answered. */
export type PlainResult = 'no-text' | 'refused' | 'no-answer';

/** The page a call works on, as the chat shows it. The address carries nothing from behind `?` or `#`. */
export interface WebTabPage {
  readonly site: string;
  readonly address: string;
  readonly title: string;
  /** `left`: a tab of his went to another site, so his release of it is over. `thin`: almost no text came. `denied`: he did not allow what was to be sent. `closed`: he closed the tab. `no-list`: the owner's list of blocked sites cannot be used. */
  readonly state: 'opened' | 'waiting' | 'read' | 'thin' | 'skipped' | 'denied' | 'stopped' | 'closed' | 'failed' | 'listed' | 'no-list' | 'left';
  /** The model opened it to work with it, or worked with it; absent where it only wanted the text. */
  readonly via?: 'open' | 'use';
  /** With `via: 'use'`: what was typed and pressed. */
  readonly did?: Pick<PageDid, 'filled' | 'pressed' | 'opened'>;
  /** A tab the owner opened himself, or the list of them (`listed`). Such a page says its site and no address. */
  readonly own?: true;
  /** When he released this tab in this call. `app`: an app of his own. */
  readonly released?: { readonly at: string; readonly app?: true };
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
  /** Whether a note the conversation holds, such as another chat, brought text of the owner's tabs into it. */
  broughtTabs?(): boolean;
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
  /** Work with the page that stands there, and hand it over as it is afterwards. */
  readonly use?: WebTabUse;
  /** The page's fields and buttons are wanted too. */
  readonly controls?: true;
  /** Before the page loads, with an empty title, and again when it is there. */
  opened(page: { readonly url: string; readonly title: string }): void;
  /** Null: it waits no more. */
  waits(need: WebTabNeed | null): void;
}

/** Work in a tab of the owner's, or only a look at what stands there. */
export interface OwnTabOrder {
  readonly tab: string;
  readonly release: TabRelease;
  /** Changes with every message of his: where he used the page himself, the Assistant waits as long as this is the same. */
  readonly turn: string;
  /** The conversation read a tab of another site: what is typed here could come from there. */
  readonly mixed: boolean;
  readonly use?: { readonly fill: WebTabUse['fill']; readonly press: string | null; /** An address of the same site. */ readonly open: string | null };
  opened(page: { readonly url: string; readonly title: string }): void;
  waits(need: WebTabNeed | null): void;
}

export type WebTabRead =
  | { readonly kind: 'page'; readonly url: string; readonly title: string; readonly html: string; readonly controls?: readonly PageControl[]; readonly did?: PageDid }
  /** `did`: what was done in a tab of the owner's before it ended. */
  | { readonly kind: 'skipped' | 'denied' | 'stopped' | 'closed'; readonly did?: PageDid }
  | { readonly kind: 'no-tab' }
  | { readonly kind: 'failed'; readonly reason: string; readonly did?: PageDid };

export interface WebTabReader {
  /** Rejects only when `signal` ends it. Waiting for the owner has no limit. */
  read(order: WebTabOrder, signal: AbortSignal): Promise<WebTabRead>;
  /** False: nothing waits under this id any more. */
  answer(needId: string, answer: WebTabAnswer): boolean;
  /** The pages the owner has open and that are loaded, error pages left out. */
  ownTabs(): readonly OwnTab[];
  /** The visible text, without frames, fields and the addresses of links. Null: the tab went elsewhere, or is gone. */
  readOwn(id: string, pass: TabPass): Promise<OwnTabText | null>;
  /** Uses a tab of the owner's as far as `release` lets it; it is asked before every step. */
  useOwn(order: OwnTabOrder, signal: AbortSignal): Promise<WebTabRead>;
  /** Forgets every sign-in and everything else the sites left in the Assistant's tabs, and closes them. */
  clear(): Promise<void>;
}

/** `ctx.webTabs`. */
export interface MainWebTabsApi {
  registerReader(make: (sites: SitesCheck, tabs: TabsCheck) => WebTabReader): () => void;
  answer(needId: string, answer: WebTabAnswer): boolean;
}
