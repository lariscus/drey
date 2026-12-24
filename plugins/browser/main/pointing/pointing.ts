/** Who is pointed at now: at most one session for each tab. */
import type { WebContents } from 'electron';
import type { BrowserTabId } from '../../shared/browser.js';
import type { PointingEvent } from '../../shared/pointing.js';
import type { PageScripts } from './page-scripts.js';
import { PointingSession } from './pointing-session.js';

export interface PointingDeps {
  pageOf(tabId: BrowserTabId): WebContents | undefined;
  scripts(): Promise<PageScripts>;
  send(event: PointingEvent): void;
  /** The keyboard goes back to Drey's window: to the note, or to the button. */
  focusWindow(): void;
}

export class Pointing {
  private readonly sessions = new Map<BrowserTabId, PointingSession>();

  constructor(private readonly deps: PointingDeps) {}

  start(tabId: BrowserTabId): void {
    const page = this.deps.pageOf(tabId);
    if (page === undefined || this.sessions.has(tabId)) {
      return;
    }
    const session = new PointingSession(page, {
      scripts: () => this.deps.scripts(),
      ended: (picked) => {
        this.sessions.delete(tabId);
        this.deps.focusWindow();
        this.deps.send(picked === null ? { tabId, kind: 'pointing', on: false } : { tabId, kind: 'picked', picked });
      },
    });
    this.sessions.set(tabId, session);
    this.deps.send({ tabId, kind: 'pointing', on: true });
    session.start();
  }

  stop(tabId: BrowserTabId): void {
    this.sessions.get(tabId)?.end();
  }
}
