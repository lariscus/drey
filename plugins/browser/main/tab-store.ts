/**
 * Where the pages of a tab keep their cookies and by which way they reach the web, when that is not the owner's own
 * store: the Assistant's tabs (`assistant/`). The tab's id says which one it belongs to, and never the window.
 */
import type { WebContents } from 'electron';
import type { BrowserTabId } from '../shared/browser.js';

export interface TabStore {
  readonly partition: string;
  /** Whether pages may be loaded now; false says so in the tab. */
  ready(): Promise<boolean>;
  /** The tab has its page, and nothing is loaded in it yet. */
  opened(tabId: BrowserTabId, contents: WebContents): void;
  closed(tabId: BrowserTabId): void;
  reasonOf(url: string, reason: string): Promise<string>;
  /** Whether a press that reaches the page now is Drey's own and not the owner's. */
  worksIn(tabId: BrowserTabId): boolean;
  /** Whether a page that would open in a new tab now opens in this one. */
  leadsHere(tabId: BrowserTabId): boolean;
  /** The owner used the tab's toolbar. */
  usedByOwner(tabId: BrowserTabId): void;
}

/** The Assistant in the owner's own tabs, as far as he released them (`assistant/own-work.ts`). */
export interface OwnTabsWork extends Pick<TabStore, 'opened' | 'closed' | 'usedByOwner' | 'worksIn'> {
  /** He scrolled or loaded the page again: the work waits, and the page may still not leave its site. */
  pausedByOwner(tabId: BrowserTabId): void;
  /** Whether a window the page asks for comes from a press of the Assistant's; then it is dealt with here. */
  takesWindow(tabId: BrowserTabId, window: { readonly url: string; readonly posts: boolean }): boolean;
}
