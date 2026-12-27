/** Pointing at an element of a page (ADR-0158): what main tells the window. */
import type { PageElement } from '../../../shared/plugin-api';
import type { BrowserTabId } from './browser.js';

/** The element the owner clicked, read as foreign data (`readPicked`), and the pictures Drey took itself. */
export interface PickedElement {
  readonly element: PageElement;
  /** PNG of the element and a little around it, form fields painted over; null when none could be taken. */
  readonly picture: Uint8Array | null;
  /** The page as it stood, for the tab alone: it lies under the note while he writes, and nobody is handed it. */
  readonly still: Uint8Array | null;
}

/** The owner's list names the site, the list cannot be used, or the page is Drey's own. */
export type PointingClosed = 'blocked' | 'list' | 'drey';

/** Main -> window. `off` comes however pointing ended, except by a click, which is `picked`. */
export type PointingEvent =
  | { readonly tabId: BrowserTabId; readonly kind: 'pointing'; readonly on: boolean; /** Why this page may not be pointed at. */ readonly closed?: PointingClosed }
  | { readonly tabId: BrowserTabId; readonly kind: 'picked'; readonly picked: PickedElement };
