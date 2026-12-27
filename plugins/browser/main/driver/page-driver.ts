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
import type { Browser, Page, Request } from 'playwright-core';
import { mouseIsFree } from '../pointing/mouse-hold.js';
import { unless } from '../unless.js';
import { DebuggerTransport } from './debugger-transport.js';

/** A page that does not let the driver in within this time hangs. */
const ATTACH_MS = 10_000;
/** A page that asks for nothing for so long has done what it does. */
const QUIET_MS = 600;
const STEP_MS = 50;

export class PageDriver {
  /** What the page asked for and has not got yet. */
  private readonly asking = new Set<Request>();

  private constructor(
    private readonly transport: DebuggerTransport,
    private readonly browser: Browser,
    private readonly page: Page,
  ) {
    page.on('request', (request) => this.asking.add(request));
    page.on('requestfinished', (request) => this.asking.delete(request));
    page.on('requestfailed', (request) => this.asking.delete(request));
  }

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

  /** Letters into the field that has the focus. */
  type(text: string): Promise<void> {
    return this.page.keyboard.insertText(text);
  }

  /** The mouse to a place of the page. */
  point(x: number, y: number): Promise<void> {
    return this.page.mouse.move(x, y);
  }

  /** The left button where the mouse is. */
  async press(): Promise<void> {
    await this.page.mouse.down();
    await this.page.mouse.up();
  }

  /** Until the page has asked for nothing new for a moment, but no longer than `most`. */
  async quiet(most: number): Promise<void> {
    const until = Date.now() + most;
    for (let still = 0; still < QUIET_MS && Date.now() < until; ) {
      await new Promise((resolve) => setTimeout(resolve, STEP_MS));
      still = this.asking.size === 0 ? still + STEP_MS : 0;
    }
  }

  /** The page is free at once; what the library still puts away does not touch it. */
  async detach(): Promise<void> {
    this.transport.close();
    await this.browser.close().catch(() => undefined);
  }
}
