/**
 * Playwright, attached to one page of Drey from inside (ADR-0177). It knows nothing about whose page it is: what may be
 * driven is decided before a driver is made. While it is attached nobody points at an element there, and it attaches
 * only once the owner's mouse is his again (`pointing/mouse-hold.ts`): a press in between reaches no page, and
 * Playwright would report it as done.
 *
 * Playwright's checks before a press stay on, and its normal settings too: without them it reports presses that
 * did not happen, or hangs on a page that is not on screen.
 */
import type { WebContents } from 'electron';
import type { Browser, Page } from 'playwright-core';
import { mouseIsFree } from '../pointing/mouse-hold.js';
import { unless } from '../unless.js';
import { DebuggerTransport } from './debugger-transport.js';

/** A page that does not let the driver in within this time hangs. */
const ATTACH_MS = 10_000;

export class PageDriver {
  private constructor(
    private readonly transport: DebuggerTransport,
    private readonly browser: Browser,
    private readonly page: Page,
  ) {}

  /** The library is large, so it is loaded here, at the first page. Rejects while something else is attached, and at once when `leave` ends it. */
  static async attach(contents: WebContents, leave: AbortSignal): Promise<PageDriver> {
    const { chromium } = await import('playwright-core');
    await unless(mouseIsFree(contents), leave);
    const transport = new DebuggerTransport(contents.debugger);
    try {
      const browser = await unless(chromium.connectOverCDP(transport, { timeout: ATTACH_MS }), leave);
      const page = browser.contexts()[0]?.pages()[0];
      if (page === undefined) {
        throw new Error('no-page');
      }
      return new PageDriver(transport, browser, page);
    } catch (error) {
      transport.close();
      throw error;
    }
  }

  /** Until the page has loaded and asks for nothing more, but no longer than `most`: some pages never stop. */
  async settled(most: number): Promise<void> {
    await this.page.waitForLoadState('networkidle', { timeout: most }).catch(() => undefined);
  }

  /** The page's fields, buttons and headings in short, with names by which they can be found again. */
  outline(): Promise<string> {
    return this.page.locator('body').ariaSnapshot({ mode: 'ai' });
  }

  /** The page is free at once; what the library still puts away does not touch it. */
  async detach(): Promise<void> {
    this.transport.close();
    await this.browser.close().catch(() => undefined);
  }
}
