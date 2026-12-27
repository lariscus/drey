/**
 * Types for the in-editor web browser tab (ADR-0042, the browser plugin
 * since ADR-0044). One main-process `WebContentsView` per browser
 * tab; this module is the contract between the plugin's main and renderer
 * entries (it compiles into both plugin trees).
 *
 * A browser tab is a fileless doc keyed `browser://<n>` -- the same key is
 * its `BrowserTabId` here. `://` guarantees it never collides with a vault
 * path.
 */

import type { PointingEvent } from './pointing.js';

/** The doc key of a browser tab: `browser://<n>`, or for a tab of the Assistant's {@link ASSISTANT_TAB} and a name of its own. */
export type BrowserTabId = string;

/** How the id of a tab of the Assistant's begins (ADR-0177): such a tab has another store and another way to the web. */
export const ASSISTANT_TAB = 'browser://assistant-';
export const isAssistantTab = (tabId: BrowserTabId): boolean => tabId.startsWith(ASSISTANT_TAB);

/** What the Assistant does in a tab of its own: it works, it waits for the owner in the page, it waits for his answer in the chat, or nothing. `using` and
 * `released` are of a tab of the owner's: it works there, or it may. */
export type AssistantTabState = 'reading' | 'waiting' | 'asking' | 'quiet' | 'using' | 'released';

/** Renderer -> main (`assistant-tab`): the owner's press in the toolbar. */
export interface BrowserAssistantArgs {
  tabId: BrowserTabId;
  action: 'continue' | 'stop';
}

/** Main -> renderer (`ctx.ipc.emit('assistant-tab', …)`): the Assistant has a new tab; its page exists already. */
export interface BrowserAssistantTab {
  tabId: BrowserTabId;
}

/**
 * A rectangle in renderer CSS pixels (what `getBoundingClientRect()`
 * returns), relative to the window's top-left. The main process multiplies
 * it by `webContents.getZoomFactor()` before `WebContentsView.setBounds`.
 */
export interface BrowserRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BrowserCreateArgs {
  tabId: BrowserTabId;
  /** Already normalised by `normalizeAddress`; `about:blank` is fine. */
  url: string;
}

export interface BrowserTabRef {
  tabId: BrowserTabId;
}

export interface BrowserSetBoundsArgs {
  tabId: BrowserTabId;
  rect: BrowserRect;
}

export interface BrowserSetVisibleArgs {
  tabId: BrowserTabId;
  visible: boolean;
}

export interface BrowserNavigateArgs {
  tabId: BrowserTabId;
  /** Already normalised by `normalizeAddress`. */
  url: string;
}

export interface BrowserPointArgs {
  tabId: BrowserTabId;
  on: boolean;
}

export interface BrowserFindArgs {
  tabId: BrowserTabId;
  query: string;
  forward: boolean;
  /** `false` starts a fresh search for `query`; `true` steps to the next hit. */
  findNext: boolean;
  matchCase: boolean;
}

export interface BrowserStopFindArgs {
  tabId: BrowserTabId;
  action: 'clearSelection' | 'keepSelection' | 'activateSelection';
}

/**
 * Main -> renderer (`ctx.ipc.emit('event', …)`), one per meaningful
 * `webContents` event. A discriminated union on `kind` so the renderer
 * reducer stays exhaustive.
 */
export type BrowserEvent =
  | {
      tabId: BrowserTabId;
      kind: 'did-navigate';
      url: string;
      canGoBack: boolean;
      canGoForward: boolean;
    }
  | { tabId: BrowserTabId; kind: 'loading'; loading: boolean }
  | { tabId: BrowserTabId; kind: 'title'; title: string }
  | { tabId: BrowserTabId; kind: 'favicon'; favicon: string | null }
  | { tabId: BrowserTabId; kind: 'found-in-page'; activeMatchOrdinal: number; matches: number }
  | { tabId: BrowserTabId; kind: 'crashed'; reason: string }
  /** The page itself (no frame in it) did not load. */
  | ({ tabId: BrowserTabId; kind: 'failed' } & BrowserLoadFailure)
  | { tabId: BrowserTabId; kind: 'assistant'; /** Null: the tab is the owner's alone again. */ state: AssistantTabState | null; /** The page that waits for his word before it is loaded. */ awaited?: string }
  | PointingEvent
  /** Ctrl+F was pressed inside the page, where the window's own keys do not reach. */
  | { tabId: BrowserTabId; kind: 'find-requested' };

/** A page that did not load: the address asked for and Chromium's name of the reason (`ERR_NAME_NOT_RESOLVED`). */
export interface BrowserLoadFailure {
  readonly url: string;
  readonly reason: string;
}

/**
 * Main -> renderer (`ctx.ipc.emit('open-tab', …)`): a `target="_blank"` /
 * `window.open` the embedded page tried to open. The renderer opens it as a
 * new browser tab.
 */
export interface BrowserOpenTabRequest {
  url: string;
  /** From a tab of the Assistant's: the new one is of its store too. */
  assistant?: boolean;
}

/** Per-tab UI state the renderer holds (`createBrowserStore`). */
export interface BrowserTabState {
  tabId: BrowserTabId;
  url: string;
  title: string;
  favicon: string | null;
  canGoBack: boolean;
  canGoForward: boolean;
  loading: boolean;
  crashed: boolean;
  failure: BrowserLoadFailure | null;
  /** Null: a tab of the owner's. */
  assistant: AssistantTabState | null;
  /** The address the Assistant wants to open here once he says so; nothing of it is loaded. */
  awaited: string | null;
  find: {
    open: boolean;
    query: string;
    activeMatch: number;
    matches: number;
  };
}
