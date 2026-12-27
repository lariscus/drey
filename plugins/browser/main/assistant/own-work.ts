/**
 * The Assistant in the owner's own tabs (ADR-0193). It works only while a release of the core's holds and the tab
 * stands on its site; both are looked at before every step. What its press leads to another site is stopped before it
 * goes out, and his own press, key or scroll pauses it at once.
 */
import type { WebContents } from 'electron';
import type { OwnTabOrder, PageSend, TabRelease, TabsCheck, WebTabAnswer, WebTabRead } from '../../../../shared/plugin-api/web-tabs.js';
import type { AssistantTabState, BrowserTabId } from '../../shared/browser.js';
import { placeOf } from '../own-pages.js';
import type { OwnTabsWork } from '../tab-store.js';
import { openPage, pageAsked } from './own-open.js';
import { OwnPage } from './own-page.js';
import { goesUnasked, type Released } from './own-rule.js';
import { Reading, type ReadingEnd } from './reading.js';
import { siteOf, useControls } from './using.js';

const HIS_INPUT = new Set(['mouseDown', 'touchStart', 'rawKeyDown', 'keyDown', 'mouseWheel', 'gestureScrollBegin']);

export interface OwnWorkPorts {
  /** Null: nothing of the Assistant is there. */
  state(tabId: BrowserTabId, state: AssistantTabState | null): void;
  /** Once nobody points at an element in the tab. */
  free(tabId: BrowserTabId): Promise<void>;
}

interface Tab {
  readonly id: BrowserTabId;
  readonly contents: WebContents;
  page: OwnPage | null;
  reading: Reading | null;
  /** The message of his the last work belonged to. */
  turn: string;
  /** He used the page himself since. */
  paused: boolean;
  /** Since the Assistant's last step he did nothing here: where the page goes now, it was led by that step. */
  led: boolean;
  /** Another site he said yes to, for the form that is sent now. */
  mayLeaveTo: string | null;
  sign: AssistantTabState | null;
}

interface Going {
  readonly url: string;
  readonly isMainFrame: boolean;
  preventDefault(): void;
}

export class OwnWorkTabs implements OwnTabsWork {
  private readonly tabs = new Map<BrowserTabId, Tab>();
  private readonly releases = new Set<TabRelease>();

  constructor(
    private readonly check: TabsCheck,
    private readonly ports: OwnWorkPorts,
  ) {}

  // -- the owner's tabs --------------------------------------------------------

  opened(id: BrowserTabId, contents: WebContents): void {
    const tab: Tab = { id, contents, page: null, reading: null, turn: '', paused: false, led: false, mayLeaveTo: null, sign: null };
    this.tabs.set(id, tab);
    contents.on('input-event', (_event, { type }) => {
      // Of its own work only the mouse button comes this way; letters are put in without a key.
      if (HIS_INPUT.has(type) && !(type === 'mouseDown' && this.worksIn(id))) {
        this.usedByOwner(id);
      }
    });
    const going = (details: Going): void => {
      const release = this.releaseOf(tab);
      const site = siteOf(details.url);
      if (details.isMainFrame && release !== undefined && tab.led && site !== release.site && site !== tab.mayLeaveTo) {
        details.preventDefault();
        this.leave(tab, release);
      }
    };
    contents.on('will-navigate', going);
    contents.on('will-redirect', going);
    contents.on('did-navigate', () => this.moved(tab));
  }

  closed(id: BrowserTabId): void {
    const tab = this.tabs.get(id);
    this.tabs.delete(id);
    tab?.reading?.end('closed');
    this.endOf(id);
  }

  usedByOwner(id: BrowserTabId): void {
    const tab = this.tabs.get(id);
    if (tab !== undefined) {
      tab.led = false;
      tab.paused = tab.reading === null;
      tab.reading?.takeOver();
    }
  }

  worksIn(id: BrowserTabId): boolean {
    return this.tabs.get(id)?.page?.use.isWorking ?? false;
  }

  takesWindow(id: BrowserTabId, { url, posts }: { readonly url: string; readonly posts: boolean }): boolean {
    const tab = this.tabs.get(id);
    const release = tab === undefined ? undefined : this.releaseOf(tab);
    if (tab === undefined || release === undefined || !tab.led) {
      return false;
    }
    if (siteOf(url) !== release.site) {
      this.leave(tab, release);
    } else if (!posts) {
      void tab.contents.loadURL(url).catch(() => undefined);
    }
    return true;
  }

  // -- the toolbar and the card --------------------------------------------------

  isAtWork(id: BrowserTabId): boolean {
    return (this.tabs.get(id)?.reading ?? null) !== null;
  }

  goOn(id: BrowserTabId): void {
    const reading = this.tabs.get(id)?.reading;
    // What would be sent is answered at the card alone, where he sees it.
    if (reading?.need?.kind !== 'send') {
      reading?.answer('continue');
    }
  }

  stop(id: BrowserTabId): void {
    const tab = this.tabs.get(id);
    tab?.reading?.end('stopped');
    if (tab !== undefined) {
      this.releaseOf(tab)?.end();
    }
  }

  answer(needId: string, answer: WebTabAnswer): boolean {
    const tab = [...this.tabs.values()].find((one) => one.reading?.need?.id === needId);
    return tab?.reading?.answer(answer) ?? false;
  }

  // -- the work ------------------------------------------------------------------

  async use(order: OwnTabOrder, signal: AbortSignal): Promise<WebTabRead> {
    const tab = this.tabs.get(order.tab);
    this.take(order.release);
    if (tab === undefined || tab.reading !== null || !this.mayUse(tab, order.release)) {
      return { kind: 'no-tab' };
    }
    const page = (tab.page ??= new OwnPage(tab.contents));
    page.use.linksAs = order.release.tab === null ? 'pressed' : 'opened';
    const reading = this.readingOf(tab, page, order);
    const cancel = (): void => reading.end('cancelled');
    const over = (): void => reading.end('stopped');
    tab.reading = reading;
    [tab.turn, tab.paused] = [order.turn, false];
    signal.addEventListener('abort', cancel, { once: true });
    order.release.over.addEventListener('abort', over, { once: true });
    if (signal.aborted) {
      cancel();
    }
    try {
      return await reading.run();
    } finally {
      signal.removeEventListener('abort', cancel);
      order.release.over.removeEventListener('abort', over);
      [tab.reading, tab.mayLeaveTo] = [null, null];
      this.show(tab);
    }
  }

  private readingOf(tab: Tab, page: OwnPage, order: OwnTabOrder): Reading {
    const { release, use } = order;
    const released: Released = { site: release.site, app: release.tab === null, mixed: order.mixed };
    const work: typeof useControls = async (asked, did, ports) => {
      const own = {
        ...ports,
        ask: async (send: PageSend): Promise<boolean> => {
          const yes = await ports.ask(send);
          tab.mayLeaveTo = yes && send.to !== undefined ? originOf(send.to) : null;
          return yes;
        },
        going: (): void => {
          ports.going();
          if (!this.mayUse(tab, release)) {
            throw new Error('went');
          }
          tab.led = true;
        },
      };
      await page.take();
      await page.settled();
      await ports.open();
      const target = pageAsked(use!, await page.use.controls(), tab.contents.getURL());
      if (target === null) {
        return useControls(asked, did, { ...own, unasked: (plan) => goesUnasked(plan, released) });
      }
      if ('fault' in target) {
        did.fault = { why: target.fault };
        return true;
      }
      return openPage(target, did, own, released);
    };
    return new Reading(
      page,
      { chat: release.chat, pass: null, controls: true, opened: order.opened, waits: order.waits, ...(use === undefined ? {} : { use: { fill: use.fill, press: use.press, free: null } }) },
      {
        state: (state) => this.sign(tab, state === 'reading' ? 'using' : state),
        free: () => this.ports.free(tab.id),
        closed: async (address) => {
          const ruling = await this.check(address);
          return 'refused' in ruling ? ruling.why : null;
        },
        isHis: async () => true,
        mustAsk: async () => false,
        allow: async () => undefined,
        used: async () => undefined,
        own: { paused: tab.paused && tab.turn === order.turn, work: use === undefined ? null : work },
      },
    );
  }

  // -- releases --------------------------------------------------------------------

  private take(release: TabRelease): void {
    if (this.releases.has(release) || release.over.aborted) {
      return;
    }
    this.releases.add(release);
    release.over.addEventListener('abort', () => {
      this.releases.delete(release);
      this.showAll();
    }, { once: true });
    this.showAll();
  }

  private releaseOf(tab: Tab): TabRelease | undefined {
    return [...this.releases].find((release) => this.mayUse(tab, release));
  }

  /** Whether it holds for this tab where the tab stands now. */
  private mayUse({ id, contents }: Tab, release: TabRelease): boolean {
    const at = contents.isDestroyed() ? null : placeOf(contents);
    return !release.over.aborted && (release.tab === null || release.tab === id) && at !== null && new URL(at).origin === release.site;
  }

  private endOf(id: BrowserTabId): void {
    [...this.releases].filter(({ tab }) => tab === id).forEach((release) => release.end());
  }

  /** Its own step leads to another site: that is stopped, and the release is over. */
  private leave(tab: Tab, release: TabRelease): void {
    tab.reading?.end({ failed: 'left' } satisfies ReadingEnd);
    release.end();
  }

  /** The tab shows another page. */
  private moved(tab: Tab): void {
    if (this.releaseOf(tab) === undefined) {
      tab.reading?.end({ failed: 'went' } satisfies ReadingEnd);
      this.endOf(tab.id);
    }
    this.show(tab);
  }

  // -- the sign ----------------------------------------------------------------------

  private showAll(): void {
    this.tabs.forEach((tab) => this.show(tab));
  }

  private show(tab: Tab): void {
    if (tab.reading === null) {
      this.sign(tab, this.releaseOf(tab) === undefined ? null : 'released');
    }
  }

  private sign(tab: Tab, state: AssistantTabState | null): void {
    if (tab.sign !== state && this.tabs.has(tab.id)) {
      tab.sign = state;
      this.ports.state(tab.id, state);
    }
  }
}

/** The card leaves out what every address begins with. */
const originOf = (shown: string): string => siteOf(/^[a-z]+:/i.test(shown) ? shown : `https://${shown}`);
