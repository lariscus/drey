/** Who is pointed at now: at most one session for each tab. */
import type { WebContents } from 'electron';
import type { BrowserTabId } from '../../shared/browser.js';
import type { PointingClosed, PointingEvent } from '../../shared/pointing.js';
import type { PageScripts } from './page-scripts.js';
import { PointingSession } from './pointing-session.js';

export interface PointingDeps {
  pageOf(tabId: BrowserTabId): WebContents | undefined;
  originOf(tabId: BrowserTabId): { readonly x: number; readonly y: number };
  /** Asks the core about the page now: why it is closed to pointing, or null. */
  closed(address: string): Promise<PointingClosed | null>;
  scripts(): Promise<PageScripts>;
  send(event: PointingEvent): void;
  /** The keyboard goes back to Drey's window: to the note, or to the button. */
  focusWindow(): void;
}

export class Pointing {
  private readonly sessions = new Map<BrowserTabId, PointingSession>();
  private readonly waiting = new Set<() => void>();

  constructor(private readonly deps: PointingDeps) {}

  async start(tabId: BrowserTabId): Promise<void> {
    const page = this.deps.pageOf(tabId);
    if (page === undefined || this.sessions.has(tabId)) {
      return;
    }
    const closed = await this.deps.closed(page.mainFrame.url);
    if (closed !== null) {
      this.deps.send({ tabId, kind: 'pointing', on: false, closed });
      return;
    }
    if (page.isDestroyed() || this.sessions.has(tabId)) {
      return;
    }
    const session = new PointingSession(page, {
      scripts: () => this.deps.scripts(),
      origin: () => this.deps.originOf(tabId),
      closed: (address) => this.deps.closed(address),
      ended: (picked, byOwner, closed) => {
        this.sessions.delete(tabId);
        this.waiting.forEach((go) => go());
        this.waiting.clear();
        if (byOwner) {
          this.deps.focusWindow();
        }
        this.deps.send(picked === null ? { tabId, kind: 'pointing', on: false, ...(closed === undefined ? {} : { closed }) } : { tabId, kind: 'picked', picked });
      },
    });
    this.sessions.set(tabId, session);
    this.deps.send({ tabId, kind: 'pointing', on: true });
    session.start();
  }

  /** Once nobody points in the tab. */
  async over(tabId: BrowserTabId): Promise<void> {
    while (this.sessions.has(tabId)) {
      await new Promise<void>((resolve) => this.waiting.add(resolve));
    }
  }

  stop(tabId: BrowserTabId): void {
    this.sessions.get(tabId)?.end(null, 'window');
  }
}
