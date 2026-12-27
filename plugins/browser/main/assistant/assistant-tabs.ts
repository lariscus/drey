/**
 * The Assistant's own tabs (ADR-0177): which one a conversation reads in, what the owner may do there meanwhile, and
 * the end of all of them. A tab is his as soon as he uses it while the Assistant does not: then no other page takes its
 * place.
 */
import { randomUUID } from 'node:crypto';
import type { WebContents } from 'electron';
import type { SitesCheck, WebTabAnswer, WebTabOrder, WebTabRead, WebTabReader } from '../../../../shared/plugin-api/web-tabs.js';
import { ASSISTANT_TAB, type AssistantTabState, type BrowserTabId } from '../../shared/browser.js';
import type { TabStore } from '../tab-store.js';
import { Reading, type ReadingEnd } from './reading.js';
import { ASSISTANT_PARTITION, TabNetwork } from './tab-network.js';
import { TabPage } from './tab-page.js';
import { UsedSites, type UsedSitesStore } from './used-sites.js';

/** So many tabs of the Assistant's stay open that the owner did not use himself. */
const KEPT = 3;
const OWNER_INPUT = new Set(['mouseDown', 'touchStart', 'rawKeyDown', 'keyDown']);

export interface AssistantTabsPorts {
  /** Makes the page and its tab in the window; undefined without a window. */
  openTab(tabId: BrowserTabId): WebContents | undefined;
  closeTab(tabId: BrowserTabId): void;
  /** `awaited`: the page that is loaded once he says so. */
  state(tabId: BrowserTabId, state: AssistantTabState, awaited?: string): void;
  failed(tabId: BrowserTabId, url: string, reason: string): void;
  /** Once nobody points at an element in the tab. */
  free(tabId: BrowserTabId): Promise<void>;
}

interface Tab {
  readonly id: BrowserTabId;
  readonly page: TabPage;
  chat: string | null;
  /** He used it himself while nobody worked in it. */
  his: boolean;
  usedAt: number;
  reading: Reading | null;
}

export class AssistantTabs implements Omit<WebTabReader, 'ownTabs' | 'readOwn' | 'useOwn'>, TabStore {
  readonly partition = ASSISTANT_PARTITION;
  private readonly tabs = new Map<BrowserTabId, Tab>();
  private readonly network: TabNetwork;
  private readonly sites: UsedSites;

  constructor(
    private readonly check: SitesCheck,
    private readonly ports: AssistantTabsPorts,
    kept: UsedSitesStore,
  ) {
    this.network = new TabNetwork(
      check,
      () => this.gateDied(),
      (page) => [...this.tabs.values()].find((tab) => tab.page.contents.id === page)?.page.forms.stops() ?? false,
    );
    this.sites = new UsedSites(kept, (address) => this.network.cookiesOf(address));
  }

  // -- the tabs' store ---------------------------------------------------------

  ready(): Promise<boolean> {
    return this.network.open();
  }

  opened(tabId: BrowserTabId, contents: WebContents): void {
    const tab: Tab = { id: tabId, page: new TabPage(contents), chat: null, his: false, usedAt: Date.now(), reading: null };
    this.tabs.set(tabId, tab);
    // A page nobody looks at makes no sound, and reaches nobody round the gate.
    contents.setAudioMuted(true);
    contents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
    const his = (): void => {
      this.used(tab);
      void this.sites.used(contents.getURL(), null); // a sign-in can be one press: a passkey, a kept password
    };
    contents.on('input-event', (_event, input) => {
      if (OWNER_INPUT.has(input.type) && !(input.type === 'mouseDown' && tab.page.use.isOwnPress(input))) {
        his();
      }
    });
    tab.page.use.usedInFrame = (how) => (how === 'press' ? his() : tab.reading?.takeOver());
  }

  closed(tabId: BrowserTabId): void {
    const tab = this.tabs.get(tabId);
    this.tabs.delete(tabId);
    tab?.reading?.end('closed');
    if (this.tabs.size === 0) {
      void this.network.close();
    }
  }

  /** Why a page of these tabs did not load, more exactly than Chromium says it. */
  async reasonOf(url: string, reason: string): Promise<string> {
    if (!this.network.isOpen) {
      return 'gate';
    }
    const closed = /^https?:/i.test(url) ? await this.network.closedBecause(url) : null;
    if (closed === 'local' || closed === 'blocked' || closed === 'list') {
      return closed;
    }
    const stopped = this.network.stoppedAtProxy(url);
    if (stopped !== null) {
      return stopped === 'login' ? 'proxy-login' : 'proxy';
    }
    if (reason === 'ERR_BLOCKED_BY_CLIENT' && this.network.wantedWindowsLogin(url)) {
      return 'windows-login';
    }
    return closed === 'no-address' ? 'ERR_NAME_NOT_RESOLVED' : reason;
  }

  // -- the reader --------------------------------------------------------------

  async read(order: WebTabOrder, signal: AbortSignal): Promise<WebTabRead> {
    const tab = order.pass === null ? this.lastOf(order.chat) : this.tabFor(order.chat);
    if (tab === undefined || tab.reading !== null) {
      return { kind: 'no-tab' };
    }
    // In a tab the owner used himself he is asked about everything.
    const asked = tab.his && order.use !== undefined ? { ...order, use: { ...order.use, free: null } } : order;
    const reading = new Reading(tab.page, asked, {
      closed: async (address) => {
        const ruling = await this.check(address);
        return 'refused' in ruling ? ruling.why : null;
      },
      state: (state, awaited) => this.ports.state(tab.id, state, awaited),
      free: () => this.ports.free(tab.id),
      isHis: (address) => this.sites.isHis(address),
      mustAsk: (address) => this.sites.mustAsk(order.chat, address),
      allow: (address) => this.sites.allow(order.chat, address),
      used: (address) => this.sites.used(address, order.chat),
    });
    const cancel = (): void => reading.end('cancelled');
    tab.reading = reading;
    tab.chat = order.chat;
    signal.addEventListener('abort', cancel, { once: true });
    if (signal.aborted) {
      cancel();
    }
    try {
      const read = (await this.network.open()) ? await reading.run() : ({ kind: 'failed', reason: 'gate' } as const);
      return read.kind === 'failed' ? { ...read, reason: await this.reasonOf(order.pass?.url ?? tab.page.contents.getURL(), read.reason) } : read;
    } finally {
      signal.removeEventListener('abort', cancel);
      tab.reading = null;
      tab.usedAt = Date.now();
      if (this.tabs.has(tab.id)) {
        this.ports.state(tab.id, 'quiet');
      }
    }
  }

  answer(needId: string, answer: WebTabAnswer): boolean {
    const tab = [...this.tabs.values()].find((one) => one.reading?.need?.id === needId);
    return tab?.reading?.answer(answer) ?? false;
  }

  async clear(): Promise<void> {
    for (const { id } of [...this.tabs.values()]) {
      this.ports.closeTab(id);
    }
    await this.network.close();
    await this.network.clear();
    await this.sites.clear();
  }

  // -- the toolbar -------------------------------------------------------------

  goOn(tabId: BrowserTabId): void {
    const reading = this.tabs.get(tabId)?.reading;
    // What would be sent is answered at the card alone, where he sees it.
    if (reading?.need?.kind !== 'send') {
      reading?.answer('continue');
    }
  }

  stop(tabId: BrowserTabId): void {
    this.end(tabId, 'stopped');
  }

  worksIn(tabId: BrowserTabId): boolean {
    return this.tabs.get(tabId)?.page.use.isWorking ?? false;
  }

  leadsHere(tabId: BrowserTabId): boolean {
    return this.tabs.get(tabId)?.page.use.isLeading ?? false;
  }

  isAtWork(tabId: BrowserTabId): boolean {
    return (this.tabs.get(tabId)?.reading ?? null) !== null;
  }

  /** He used the tab: its page, or its toolbar. */
  usedByOwner(tabId: BrowserTabId): void {
    const tab = this.tabs.get(tabId);
    if (tab !== undefined) {
      this.used(tab);
    }
  }

  // -- inside ------------------------------------------------------------------

  private used(tab: Tab): void {
    tab.page.contents.setAudioMuted(false);
    if (tab.reading === null) {
      tab.his = true;
    } else {
      tab.reading.takeOver();
    }
  }

  private lastOf(chat: string): Tab | undefined {
    return [...this.tabs.values()].filter((tab) => tab.chat === chat).sort((a, b) => b.usedAt - a.usedAt)[0];
  }

  /** The conversation's own tab, else a new one, else the one not used for the longest time. */
  private tabFor(chat: string): Tab | undefined {
    const free = [...this.tabs.values()].filter((tab) => tab.reading === null && !tab.his).sort((a, b) => a.usedAt - b.usedAt);
    const own = free.find((tab) => tab.chat === chat);
    const kept = [...this.tabs.values()].filter((tab) => !tab.his).length;
    return own ?? (kept >= KEPT ? free[0] : undefined) ?? this.newTab();
  }

  private newTab(): Tab | undefined {
    const tabId = `${ASSISTANT_TAB}${randomUUID().slice(0, 8)}`;
    return this.ports.openTab(tabId) === undefined ? undefined : this.tabs.get(tabId);
  }

  private end(tabId: BrowserTabId, how: ReadingEnd): void {
    this.tabs.get(tabId)?.reading?.end(how);
  }

  private gateDied(): void {
    for (const tab of this.tabs.values()) {
      tab.reading?.end({ failed: 'gate' });
      this.ports.failed(tab.id, tab.page.contents.getURL(), 'gate');
    }
  }
}
