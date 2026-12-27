import {
  ASSISTANT_TAB,
  isAssistantTab,
  type BrowserAssistantArgs,
  type BrowserEvent,
  type BrowserFindArgs,
  type BrowserRect,
  type BrowserStopFindArgs,
  type BrowserTabState,
} from '../shared/browser.js';
import { hostOf } from './load-failure.js';
import { normalizeAddress } from './normalize-address.js';

/**
 * Renderer-side state of the browser plugin (ADR-0042, ADR-0044):
 * the per-tab chrome state, the `browser://<n>` key mint, the event
 * reducer and the lifecycle, framework-free. The pane chrome
 * (`mountBrowserTab`) renders from it; the doc itself never enters this DOM.
 */

/** The native-view control channel (the plugin main's handlers). */
export interface BrowserPorts {
  create(args: { tabId: string; url: string }): void;
  destroy(args: { tabId: string }): void;
  setBounds(args: { tabId: string; rect: BrowserRect }): void;
  setVisible(args: { tabId: string; visible: boolean }): void;
  navigate(args: { tabId: string; url: string }): void;
  goBack(args: { tabId: string }): void;
  goForward(args: { tabId: string }): void;
  reload(args: { tabId: string }): void;
  stop(args: { tabId: string }): void;
  point(args: { tabId: string; on: boolean }): void;
  assistant(args: BrowserAssistantArgs): void;
  find(args: BrowserFindArgs): void;
  stopFind(args: BrowserStopFindArgs): void;
}

/**
 * The tab-registry links. A browser tab is a doc of kind `browser`; the
 * store calls into the documents API exactly where the pre-plugin
 * `BrowserViewService` called `EditorService` directly.
 */
export interface BrowserStoreLinks {
  /** `quietly`: he did not ask for it, so what he works in stays in front. */
  openDoc(tabId: string, quietly: boolean): void;
  closeDoc(tabId: string): void;
  renameDoc(tabId: string, title: string): void;
  /** A tab's name until its page has one, from the catalog. */
  readonly newTabTitle: string;
}

const DEFAULT_STATE = (tabId: string, title: string): BrowserTabState => ({
  tabId,
  url: '',
  title,
  favicon: null,
  canGoBack: false,
  canGoForward: false,
  loading: false,
  crashed: false,
  failure: null,
  assistant: isAssistantTab(tabId) ? 'quiet' : null,
  awaited: null,
  find: { open: false, query: '', activeMatch: 0, matches: 0 },
});

export interface BrowserStore {
  tabState(tabId: string): BrowserTabState | undefined;
  /** True while an overlay is up or a layout gesture runs (views must hide). */
  hidden(): boolean;
  openTab(rawInput?: string): void;
  /** From a page of the Assistant's, on the owner's press: a tab of the same store. */
  openAssistantTab(url: string): void;
  /** Main made a tab of the Assistant's with its page: it needs its place in the window. */
  showAssistantTab(tabId: string): void;
  /** The page is gone already. */
  closeTab(tabId: string): void;
  /** The owner's press in the toolbar of such a tab. */
  assistantDo(tabId: string, action: BrowserAssistantArgs['action']): void;
  /** Session restore: the tab comes back with its key, address and title; its page loads when it is shown. */
  restoreTab(tabId: string, lastUrl: string, title?: string): void;
  /** The tab is on screen: a restored one loads its page now. */
  show(tabId: string): void;
  /** Destroys state + native view for every tab no longer in `alivePaths`. */
  syncOpenDocs(alivePaths: readonly string[]): void;
  /** "Native surfaces must hide" push (`api.env.onNativeSurfaceVisibility`). */
  setHidden(hidden: boolean): void;
  navigate(tabId: string, rawInput: string): void;
  back(tabId: string): void;
  forward(tabId: string): void;
  reload(tabId: string): void;
  stop(tabId: string): void;
  setBounds(tabId: string, rect: BrowserRect): void;
  openFind(tabId: string): void;
  closeFind(tabId: string): void;
  find(tabId: string, query: string, forward: boolean, matchCase?: boolean): void;
  reduce(event: BrowserEvent): void;
  onChange(listener: () => void): () => void;
}

export function createBrowserStore(ports: BrowserPorts, links: BrowserStoreLinks): BrowserStore {
  let state: Record<string, BrowserTabState> = {};
  let hidden = false;
  let seq = 0;
  const lastFindQuery = new Map<string, string>();
  /** Restored tabs that were not shown yet: they have no page. */
  const unshown = new Set<string>();
  const listeners = new Set<() => void>();

  const notify = (): void => {
    for (const listener of [...listeners]) {
      listener();
    }
  };

  const patch = (tabId: string, partial: Partial<BrowserTabState>): void => {
    const cur = state[tabId];
    if (cur) {
      state = { ...state, [tabId]: { ...cur, ...partial } };
    }
  };

  const patchFind = (tabId: string, partial: Partial<BrowserTabState['find']>): void => {
    const cur = state[tabId];
    if (cur) {
      state = { ...state, [tabId]: { ...cur, find: { ...cur.find, ...partial } } };
    }
  };

  /** Drops a tab's chrome state and its native view. */
  const forget = (tabId: string): void => {
    const { [tabId]: _gone, ...rest } = state;
    state = rest;
    lastFindQuery.delete(tabId);
    unshown.delete(tabId);
    ports.destroy({ tabId });
  };

  /** A new tab with its place in the window; `make`: its page is still to be made. */
  const begin = (tabId: string, url: string, { make, quietly }: { readonly make: boolean; readonly quietly: boolean }): void => {
    state = { ...state, [tabId]: { ...DEFAULT_STATE(tabId, links.newTabTitle), url } };
    links.openDoc(tabId, quietly);
    if (make) {
      ports.create({ tabId, url });
    }
    notify();
  };

  const store: BrowserStore = {
    tabState: (tabId) => state[tabId],
    hidden: () => hidden,

    openTab(rawInput?: string): void {
      begin(`browser://${++seq}`, normalizeAddress(rawInput ?? '') || 'about:blank', { make: true, quietly: false });
    },

    openAssistantTab: (url) => begin(`${ASSISTANT_TAB}${crypto.randomUUID().slice(0, 8)}`, url, { make: true, quietly: false }),
    showAssistantTab(tabId: string): void {
      if (state[tabId] === undefined && isAssistantTab(tabId)) {
        begin(tabId, '', { make: false, quietly: true });
      }
    },
    closeTab: (tabId) => links.closeDoc(tabId),
    assistantDo: (tabId, action) => ports.assistant({ tabId, action }),

    restoreTab(tabId: string, lastUrl: string, title = ''): void {
      const n = Number(tabId.replace('browser://', ''));
      if (Number.isFinite(n)) {
        seq = Math.max(seq, n);
      }
      const url = lastUrl && lastUrl !== 'about:blank' ? lastUrl : 'about:blank';
      state = { ...state, [tabId]: { ...DEFAULT_STATE(tabId, links.newTabTitle), url } };
      unshown.add(tabId);
      links.openDoc(tabId, false);
      if (title !== '') {
        patch(tabId, { title });
        links.renameDoc(tabId, title);
      }
      notify();
    },

    show(tabId: string): void {
      const url = state[tabId]?.url;
      if (url !== undefined && unshown.delete(tabId)) {
        ports.create({ tabId, url });
      }
    },

    syncOpenDocs(alivePaths: readonly string[]): void {
      const alive = new Set(alivePaths);
      const gone = Object.keys(state).filter((id) => !alive.has(id));
      if (gone.length === 0) {
        return;
      }
      for (const id of gone) {
        forget(id);
      }
      notify();
    },

    setHidden(next: boolean): void {
      if (hidden === next) {
        return;
      }
      hidden = next;
      notify();
    },

    navigate(tabId: string, rawInput: string): void {
      const url = normalizeAddress(rawInput);
      if (!url) {
        return;
      }
      patch(tabId, { url });
      ports.navigate({ tabId, url });
      notify();
    },

    back: (tabId) => ports.goBack({ tabId }),
    forward: (tabId) => ports.goForward({ tabId }),
    reload: (tabId) => ports.reload({ tabId }),
    stop: (tabId) => ports.stop({ tabId }),
    setBounds: (tabId, rect) => ports.setBounds({ tabId, rect }),

    openFind(tabId: string): void {
      patchFind(tabId, { open: true });
      notify();
    },

    closeFind(tabId: string): void {
      patchFind(tabId, { open: false, query: '', activeMatch: 0, matches: 0 });
      lastFindQuery.delete(tabId);
      ports.stopFind({ tabId, action: 'clearSelection' });
      notify();
    },

    find(tabId: string, query: string, forward: boolean, matchCase = false): void {
      patchFind(tabId, { query });
      if (query === '') {
        ports.stopFind({ tabId, action: 'clearSelection' });
        lastFindQuery.delete(tabId);
        notify();
        return;
      }
      const findNext = lastFindQuery.get(tabId) === query;
      lastFindQuery.set(tabId, query);
      ports.find({ tabId, query, forward, findNext, matchCase });
      notify();
    },

    reduce(event: BrowserEvent): void {
      const { tabId } = event;
      if (!state[tabId]) {
        return;
      }
      switch (event.kind) {
        case 'did-navigate':
          patch(tabId, {
            url: event.url,
            canGoBack: event.canGoBack,
            canGoForward: event.canGoForward,
            crashed: false,
            failure: null,
          });
          break;
        case 'loading':
          // A new try: the page may show again, whatever became of the last one.
          patch(tabId, event.loading ? { loading: true, crashed: false, failure: null } : { loading: false });
          break;
        case 'title': {
          const title = event.title.trim() || links.newTabTitle;
          patch(tabId, { title });
          links.renameDoc(tabId, title);
          break;
        }
        case 'favicon':
          patch(tabId, { favicon: event.favicon });
          break;
        case 'found-in-page':
          patchFind(tabId, { activeMatch: event.activeMatchOrdinal, matches: event.matches });
          break;
        case 'crashed':
          patch(tabId, { crashed: true, loading: false });
          break;
        case 'failed':
          patch(tabId, { url: event.url, failure: { url: event.url, reason: event.reason } });
          break;
        case 'assistant':
          patch(tabId, { assistant: event.state, awaited: event.awaited ?? null });
          links.renameDoc(tabId, event.awaited === undefined ? (state[tabId]?.title ?? '') : hostOf(event.awaited));
          break;
        case 'find-requested':
          patchFind(tabId, { open: true });
          break;
      }
      notify();
    },

    onChange(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };

  return store;
}
