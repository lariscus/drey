import {
  app,
  BrowserWindow,
  clipboard,
  Menu,
  session,
  shell,
  WebContentsView,
  type ContextMenuParams,
  type WebContents,
} from 'electron';
import type {
  BrowserEvent,
  BrowserRect,
  BrowserStopFindArgs,
  BrowserTabId,
} from '../shared/browser.js';
import { acceptLanguagesOf } from './accept-languages.js';
import { SHARED_WORKERS } from './assistant/no-windows-login.js';
import { isAllowedAddress, isAllowedNavigation } from './allowed-address.js';
import { contextMenuItems, type MenuText } from './context-menu.js';
import type { OwnTabsWork, TabStore } from './tab-store.js';

/**
 * Owns one `WebContentsView` per in-editor browser tab (ADR-0042; the
 * browser plugin's main side since ADR-0044).
 *
 * Each view is a native surface composited *above* the whole DOM, so this
 * class is deliberately dumb about layout: the renderer streams the client
 * rect of its chrome placeholder (`setBounds`) and a visibility flag
 * (`setVisible`, driven by pane focus / window blur / open overlays), and
 * the manager just applies them. It also runs the per-view security
 * handlers -- the main window's own `will-navigate` / `setWindowOpenHandler`
 * are on a different `webContents` and do not cover these.
 *
 * Pushes go through the callbacks the plugin's `activate` provides (`send`
 * / `requestOpenTab`) instead of fixed IPC channels -- everything crosses
 * the generic plugin bridge (`plugin:event`).
 */

/** Cookies + storage for every browser tab. Isolated from the app's own session. */
const PARTITION = 'persist:webtab';

/** Within this time a page opens the mail program once. */
const MAIL_PAUSE_MS = 1000;
/** So long after a press or a key in the page what it asks for counts as the owner's: a mail address, a new tab. */
const OWNER_INPUT_MS = 2000;
const OWNER_INPUT = new Set(['mouseDown', 'mouseUp', 'rawKeyDown', 'keyDown', 'keyUp', 'gestureTap', 'touchEnd']);
/** Chromium's code for a load that was stopped or replaced by another: nothing failed. */
const ERR_ABORTED = -3;
/**
 * A page that was never on screen is laid out as if it had this size. It is said before the view is hidden: a hidden page
 * hears of no size, and one without any has no place where something could be pressed.
 */
const UNSEEN = { x: 0, y: 0, width: 1280, height: 900 };

interface Entry {
  readonly view: WebContentsView;
  desiredBounds: BrowserRect | null;
  desiredVisible: boolean;
  /** The query the last `findInPage` ran, so a repeat call can step (`findNext`). */
  lastFindQuery: string | null;
}

export class BrowserViewManager {
  private readonly entries = new Map<BrowserTabId, Entry>();
  /** Tabs whose pages are not in the owner's own store. */
  private otherStore: { readonly holds: (tabId: BrowserTabId) => boolean; readonly store: TabStore } | null = null;
  /** The Assistant's work in the owner's own tabs. */
  private ownWork: OwnTabsWork | null = null;
  private win: BrowserWindow | null = null;
  /** True while the window is blurred / minimized / hidden -- every view is forced hidden. */
  private windowObscured = false;
  private partitionPrepared = false;
  private mailOpenedAt = 0;

  constructor(
    private readonly getMainWindow: () => BrowserWindow | null,
    private readonly send: (event: BrowserEvent) => void,
    private readonly requestOpenTab: (url: string, from: BrowserTabId) => void,
    private readonly t: MenuText,
  ) {}

  /**
   * Binds the live window and its focus lifecycle. Safe to call again on
   * the `app 'activate'` recreate path -- it rebinds and re-parents every
   * surviving view into the new window's `contentView`.
   */
  attach(win: BrowserWindow): void {
    this.win = win;
    this.windowObscured = !win.isFocused();

    const hideAll = (): void => {
      this.windowObscured = true;
      for (const [, entry] of this.entries) {
        entry.view.setVisible(false);
      }
    };
    const restoreAll = (): void => {
      this.windowObscured = false;
      for (const [, entry] of this.entries) {
        entry.view.setVisible(entry.desiredVisible);
      }
    };

    win.on('blur', hideAll);
    win.on('minimize', hideAll);
    win.on('hide', hideAll);
    win.on('focus', restoreAll);
    win.on('restore', restoreAll);
    win.on('show', restoreAll);

    // Re-parent any view that outlived a previous window (macOS re-activate).
    for (const [, entry] of this.entries) {
      win.contentView.addChildView(entry.view);
      entry.view.setVisible(entry.desiredVisible && !this.windowObscured);
      if (entry.desiredBounds) {
        this.applyBounds(entry, entry.desiredBounds);
      }
    }
  }

  /** The tabs `holds` names have their pages in `store`. Said before the first tab is made. */
  useStore(holds: (tabId: BrowserTabId) => boolean, store: TabStore): void {
    this.otherStore = { holds, store };
  }

  /** Said before the first tab is made. */
  useOwnWork(work: OwnTabsWork): void {
    this.ownWork = work;
  }

  /** `url` null: whoever makes the tab loads its page. */
  create(tabId: BrowserTabId, url: string | null): void {
    if (this.entries.has(tabId)) {
      return;
    }
    const store = this.storeOf(tabId);
    const win = this.win ?? this.getMainWindow();
    if (!win) {
      return;
    }
    if (store === null) {
      this.preparePartition();
    }

    let view: WebContentsView | null = null;
    try {
      view = new WebContentsView({
        webPreferences: {
          partition: store?.partition ?? PARTITION,
          // Nobody may be looking when such a page asks something of its own.
          ...(store === null ? {} : { disableDialogs: true, disableBlinkFeatures: SHARED_WORKERS }),
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          webSecurity: true,
          // No preload: this is untrusted web content, it gets no bridge.
        },
      });
      const entry: Entry = { view, desiredBounds: null, desiredVisible: false, lastFindQuery: null };
      this.entries.set(tabId, entry);

      win.contentView.addChildView(view);
      view.setBounds(UNSEEN);
      view.setVisible(false);
      view.setBorderRadius?.(0);
      this.wireSecurity(tabId, view.webContents);
      this.wireEvents(tabId, view.webContents);
      this.wireFindKey(tabId, view.webContents);
      this.wireContextMenu(tabId, view.webContents);
      this.stripElectronFromUserAgent(view.webContents);
      if (store !== null) {
        store.opened(tabId, view.webContents);
      } else {
        this.ownWork?.opened(tabId, view.webContents);
      }
      if (url === null) {
        return;
      }

      // A tab with an address was opened by the owner or restored: what stands there is his.
      store?.usedByOwner(tabId);
      // The address comes from the window or a saved session: one that is not allowed shows a blank page.
      this.load(tabId, isAllowedAddress(url) ? url : 'about:blank');
    } catch (err) {
      // Roll back a half-created view so it can never leak.
      this.entries.delete(tabId);
      (store ?? this.ownWork)?.closed(tabId);
      try {
        if (view) {
          win.contentView.removeChildView(view);
          view.webContents.close();
        }
      } catch {
        /* ignore */
      }
      console.warn(
        `browser tab ${tabId}: create failed -- ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  destroy(tabId: BrowserTabId): void {
    const entry = this.entries.get(tabId);
    if (!entry) {
      return;
    }
    this.entries.delete(tabId);
    this.workOf(tabId)?.closed(tabId);
    try {
      (this.win ?? this.getMainWindow())?.contentView.removeChildView(entry.view);
    } catch {
      /* window already gone */
    }
    try {
      entry.view.webContents.close();
    } catch {
      /* already closed */
    }
  }

  destroyAll(): void {
    for (const tabId of [...this.entries.keys()]) {
      this.destroy(tabId);
    }
  }

  setBounds(tabId: BrowserTabId, rect: BrowserRect): void {
    const entry = this.entries.get(tabId);
    if (!entry) {
      return;
    }
    entry.desiredBounds = rect;
    this.applyBounds(entry, rect);
  }

  setVisible(tabId: BrowserTabId, visible: boolean): void {
    const entry = this.entries.get(tabId);
    if (!entry) {
      return;
    }
    entry.desiredVisible = visible;
    entry.view.setVisible(visible && !this.windowObscured);
  }

  navigate(tabId: BrowserTabId, url: string): void {
    if (this.entries.has(tabId) && isAllowedAddress(url)) {
      this.workOf(tabId)?.usedByOwner(tabId);
      this.load(tabId, url);
    }
  }

  goBack(tabId: BrowserTabId): void {
    const wc = this.entries.get(tabId)?.view.webContents;
    if (wc?.navigationHistory.canGoBack()) {
      this.workOf(tabId)?.usedByOwner(tabId);
      wc.navigationHistory.goBack();
    }
  }

  goForward(tabId: BrowserTabId): void {
    const wc = this.entries.get(tabId)?.view.webContents;
    if (wc?.navigationHistory.canGoForward()) {
      this.workOf(tabId)?.usedByOwner(tabId);
      wc.navigationHistory.goForward();
    }
  }

  reload(tabId: BrowserTabId): void {
    const contents = this.entries.get(tabId)?.view.webContents;
    const store = this.storeOf(tabId);
    if (store === null) {
      this.ownWork?.pausedByOwner(tabId);
      contents?.reload();
    } else {
      store.usedByOwner(tabId);
      void store.ready().then(() => (contents?.isDestroyed() === false ? contents.reload() : undefined));
    }
  }

  stop(tabId: BrowserTabId): void {
    this.entries.get(tabId)?.view.webContents.stop();
  }

  find(tabId: BrowserTabId, query: string, forward: boolean, findNext: boolean, matchCase: boolean): void {
    const entry = this.entries.get(tabId);
    if (!entry || query === '') {
      return;
    }
    const wc = entry.view.webContents;
    const stepping = findNext && entry.lastFindQuery === query;
    entry.lastFindQuery = query;
    wc.findInPage(query, { forward, findNext: stepping, matchCase });
  }

  stopFind(tabId: BrowserTabId, action: BrowserStopFindArgs['action']): void {
    const entry = this.entries.get(tabId);
    if (!entry) {
      return;
    }
    entry.lastFindQuery = null;
    entry.view.webContents.stopFindInPage(action);
  }

  /** The page of a tab, for what works on a page and not on its view (`pointing/`). */
  pageOf(tabId: BrowserTabId): WebContents | undefined {
    return this.entries.get(tabId)?.view.webContents;
  }

  /** The pages of the owner's own store. */
  ownPages(): readonly (readonly [BrowserTabId, WebContents])[] {
    return [...this.entries].flatMap(([tabId, { view }]) => (this.storeOf(tabId) === null ? [[tabId, view.webContents] as const] : []));
  }

  /** The upper left corner of a tab's page on the screen. */
  originOf(tabId: BrowserTabId): { readonly x: number; readonly y: number } {
    const window = (this.win ?? this.getMainWindow())?.getContentBounds();
    const view = this.entries.get(tabId)?.view.getBounds();
    return { x: (window?.x ?? 0) + (view?.x ?? 0), y: (window?.y ?? 0) + (view?.y ?? 0) };
  }

  // --- internals --------------------------------------------------------

  private storeOf(tabId: BrowserTabId): TabStore | null {
    return this.otherStore?.holds(tabId) === true ? this.otherStore.store : null;
  }

  /** Who works in the tab beside the owner. */
  private workOf(tabId: BrowserTabId): Pick<TabStore, 'closed' | 'usedByOwner' | 'worksIn'> | null {
    return this.storeOf(tabId) ?? this.ownWork;
  }

  /** A bad address surfaces as a did-fail-load event, not as a throw. */
  private load(tabId: BrowserTabId, url: string): void {
    const contents = this.entries.get(tabId)?.view.webContents;
    const store = this.storeOf(tabId);
    if (store === null) {
      void contents?.loadURL(url).catch(() => undefined);
      return;
    }
    void store.ready().then((ready) => {
      if (!ready) {
        this.send({ tabId, kind: 'failed', url, reason: 'gate' });
      } else if (contents?.isDestroyed() === false) {
        void contents.loadURL(url).catch(() => undefined);
      }
    });
  }

  private loadFailed(tabId: BrowserTabId, url: string, reason: string): void {
    const store = this.storeOf(tabId);
    if (store === null) {
      this.send({ tabId, kind: 'failed', url, reason });
    } else {
      void store.reasonOf(url, reason).then((better) => this.send({ tabId, kind: 'failed', url, reason: better }));
    }
  }

  private applyBounds(entry: Entry, rect: BrowserRect): void {
    const win = this.win ?? this.getMainWindow();
    if (!win) {
      return;
    }
    const factor = win.webContents.getZoomFactor() || 1;
    const [cw, ch] = win.getContentSize();
    const x = Math.round(rect.x * factor);
    const y = Math.round(rect.y * factor);
    const width = Math.round(rect.width * factor);
    const height = Math.round(rect.height * factor);
    entry.view.setBounds({
      x: Math.max(0, Math.min(x, cw)),
      y: Math.max(0, Math.min(y, ch)),
      width: Math.max(0, Math.min(width, cw - Math.max(0, x))),
      height: Math.max(0, Math.min(height, ch - Math.max(0, y))),
    });
  }

  private preparePartition(): void {
    if (this.partitionPrepared) {
      return;
    }
    this.partitionPrepared = true;
    const ses = session.fromPartition(PARTITION);
    // D-126: Chromium's UI language is en-GB; pages still get the OS's languages.
    const acceptLanguages = acceptLanguagesOf(app.getPreferredSystemLanguages());
    if (acceptLanguages !== null) {
      ses.setUserAgent(ses.getUserAgent(), acceptLanguages);
    }
    // Deny every powerful permission by default (geolocation, notifications,
    // camera/mic, …). Revisit per-permission if a real need turns up.
    ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    ses.setPermissionCheckHandler(() => false);
  }

  private stripElectronFromUserAgent(wc: WebContents): void {
    const ua = wc
      .getUserAgent()
      .replace(/\s?(Electron|Drey)\/[^\s]+/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    wc.setUserAgent(ua);
  }

  private wireSecurity(tabId: BrowserTabId, wc: WebContents): void {
    let inputAt = -Infinity;
    wc.on('input-event', (_event, input) => {
      if (OWNER_INPUT.has(input.type) && this.workOf(tabId)?.worksIn(tabId) !== true) {
        inputAt = Date.now();
      }
    });
    const guard = (details: { readonly url: string; readonly isMainFrame: boolean; preventDefault(): void }): void => {
      if (!isAllowedNavigation(details)) {
        details.preventDefault();
        this.openMail(details.url, inputAt);
      }
    };
    wc.on('will-navigate', guard);
    wc.on('will-redirect', guard);
    wc.on('will-frame-navigate', guard);
    wc.setWindowOpenHandler(({ url, postBody }) => {
      if (this.storeOf(tabId) === null && this.ownWork?.takesWindow(tabId, { url, posts: postBody !== undefined }) === true) {
        return { action: 'deny' }; // the Assistant's press asked for it: no tab he did not release
      }
      if (/^https?:/i.test(url) && postBody === undefined && this.storeOf(tabId)?.leadsHere(tabId) === true) {
        void wc.loadURL(url).catch(() => undefined);
      } else if (/^https?:/i.test(url)) {
        // A page of the Assistant's opens another one only where the owner pressed: otherwise nobody asked for it.
        if (this.storeOf(tabId) === null || Date.now() - inputAt <= OWNER_INPUT_MS) {
          this.requestOpenTab(url, tabId);
        }
      } else {
        this.openMail(url, inputAt);
      }
      return { action: 'deny' };
    });
  }

  /**
   * A mail address goes to the mail program, once per press or key of the owner in that page (`inputAt`): a script of
   * the page or of a frame in it starts nothing by itself. One click reaches several navigation events, and letting go
   * of a key is an input too: within a second only the first counts.
   */
  private openMail(url: string, inputAt: number): void {
    const now = Date.now();
    if (!/^mailto:/i.test(url) || now - inputAt > OWNER_INPUT_MS || inputAt <= this.mailOpenedAt || now - this.mailOpenedAt < MAIL_PAUSE_MS) {
      return;
    }
    this.mailOpenedAt = now;
    void shell.openExternal(url).catch(() => undefined);
  }

  /** Ctrl+F inside the page: the keys go to the page, so the window's find bar is asked from here and takes the focus. */
  private wireFindKey(tabId: BrowserTabId, wc: WebContents): void {
    wc.on('before-input-event', (event, input) => {
      const plain = (input.control || input.meta) && !input.alt && !input.shift;
      if (input.type !== 'keyDown' || !plain || input.key.toLowerCase() !== 'f') {
        return;
      }
      event.preventDefault();
      (this.win ?? this.getMainWindow())?.webContents.focus();
      this.send({ tabId, kind: 'find-requested' });
    });
  }

  /**
   * A right-click menu for the embedded page. Electron shows no context
   * menu of its own, so this is the whole thing: navigation, the standard
   * clipboard verbs (gated on `params.editFlags`), link / image actions,
   * and "search the selection" -- link and search actions open a new
   * browser tab via the same `open-tab` push as a popup.
   */
  private wireContextMenu(tabId: BrowserTabId, wc: WebContents): void {
    wc.on('context-menu', (_event, params: ContextMenuParams) => {
      const win = this.win ?? this.getMainWindow();
      if (!win) {
        return;
      }
      const items = contextMenuItems(wc, params, (url) => this.requestOpenTab(url, tabId), this.t);
      Menu.buildFromTemplate(items).popup({ window: win });
    });
  }

  private wireEvents(tabId: BrowserTabId, wc: WebContents): void {
    const navState = (): { canGoBack: boolean; canGoForward: boolean } => ({
      canGoBack: wc.navigationHistory.canGoBack(),
      canGoForward: wc.navigationHistory.canGoForward(),
    });
    const emitNav = (url: string): void =>
      this.send({ tabId, kind: 'did-navigate', url, ...navState() });

    wc.on('did-start-loading', () => this.send({ tabId, kind: 'loading', loading: true }));
    wc.on('did-stop-loading', () => this.send({ tabId, kind: 'loading', loading: false }));
    wc.on('did-navigate', (_e, url) => emitNav(url));
    wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
      if (isMainFrame) {
        emitNav(url);
      }
    });
    wc.on('page-title-updated', (_e, title) => this.send({ tabId, kind: 'title', title }));
    wc.on('page-favicon-updated', (_e, favicons) =>
      this.send({ tabId, kind: 'favicon', favicon: favicons[0] ?? null }),
    );
    wc.on('found-in-page', (_e, result) =>
      this.send({
        tabId,
        kind: 'found-in-page',
        activeMatchOrdinal: result.activeMatchOrdinal,
        matches: result.matches,
      }),
    );
    wc.on('did-fail-load', (_e, code, reason, url, isMainFrame) => {
      if (isMainFrame && code !== ERR_ABORTED) {
        this.loadFailed(tabId, url, reason);
      }
    });
    wc.on('render-process-gone', (_e, details) =>
      this.send({ tabId, kind: 'crashed', reason: details.reason }),
    );
  }
}
