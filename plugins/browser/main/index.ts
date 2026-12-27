import type { MainPluginContext, MainPluginModule } from '../../../shared/plugin-api';
import type {
  BrowserAssistantArgs,
  BrowserCreateArgs,
  BrowserFindArgs,
  BrowserNavigateArgs,
  BrowserPointArgs,
  BrowserSetBoundsArgs,
  BrowserSetVisibleArgs,
  BrowserStopFindArgs,
  BrowserTabRef,
} from '../shared/browser.js';
import { isAssistantTab } from '../shared/browser.js';
import { AssistantTabs } from './assistant/assistant-tabs.js';
import { pageScripts } from './pointing/page-scripts.js';
import { Pointing } from './pointing/pointing.js';
import { BrowserViewManager } from './view-manager.js';

/** The sites the owner used himself in the Assistant's tabs (`assistant/used-sites.ts`), names only. */
const USED_SITES = 'assistantUsedSites';

/** Reads one string field out of an untrusted bridge payload. */
function str(payload: unknown, field: string): string {
  const value = (payload as Record<string, unknown> | null)?.[field];
  return typeof value === 'string' ? value : '';
}

function num(payload: unknown, field: string): number {
  const value = (payload as Record<string, unknown> | null)?.[field];
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function bool(payload: unknown, field: string): boolean {
  return (payload as Record<string, unknown> | null)?.[field] === true;
}

/**
 * The browser plugin's main entry (ADR-0042; converted in ADR-0044): owns the native `WebContentsView` per tab and binds it to the main
 * window's lifecycle. The interesting logic (bounds math, security
 * handlers, event forwarding) lives in `BrowserViewManager`; these
 * handlers are thin delegates, exactly as the old `browser-handlers.ts`
 * was. Events flow back as `event` / `open-tab` pushes over the generic
 * plugin bridge.
 */
const plugin: MainPluginModule = {
  activate(ctx: MainPluginContext) {
    const manager = new BrowserViewManager(
      () => ctx.app.getMainWindow(),
      (event) => ctx.ipc.emit('event', event),
      (url, from) => ctx.ipc.emit('open-tab', { url, assistant: isAssistantTab(from) }),
      (key, params) => ctx.i18n.t(key, params),
    );

    const pointing = new Pointing({
      pageOf: (tabId) => manager.pageOf(tabId),
      originOf: (tabId) => manager.originOf(tabId),
      scripts: pageScripts,
      send: (event) => ctx.ipc.emit('event', event),
      focusWindow: () => ctx.app.getMainWindow()?.webContents.focus(),
    });

    let assistant: AssistantTabs | null = null;
    ctx.webTabs.registerReader((sites) => {
      assistant = new AssistantTabs(sites, {
        openTab: (tabId) => {
          manager.create(tabId, null);
          const page = manager.pageOf(tabId);
          if (page !== undefined) {
            ctx.ipc.emit('assistant-tab', { tabId });
          }
          return page;
        },
        closeTab: (tabId) => {
          manager.destroy(tabId);
          ctx.ipc.emit('close-tab', { tabId });
        },
        state: (tabId, state) => ctx.ipc.emit('event', { tabId, kind: 'assistant', state }),
        failed: (tabId, url, reason) => ctx.ipc.emit('event', { tabId, kind: 'failed', url, reason }),
        free: (tabId) => pointing.over(tabId),
      }, { get: () => ctx.config.get(USED_SITES), set: (used) => ctx.config.set(USED_SITES, used) });
      manager.useStore(isAssistantTab, assistant);
      return assistant;
    });

    // The window arrives after activation (plugins activate first) -- bind
    // then, and drop every view with it. `onWillQuit` is the shutdown
    // backstop.
    ctx.app.onMainWindowCreated((win) => {
      manager.attach(win);
      win.on('closed', () => manager.destroyAll());
    });
    ctx.app.onWillQuit(() => manager.destroyAll());

    ctx.ipc.handle('create', (payload) => {
      const args = payload as BrowserCreateArgs;
      manager.create(str(args, 'tabId'), str(args, 'url'));
    });
    ctx.ipc.handle('destroy', (payload) => {
      manager.destroy(str(payload as BrowserTabRef, 'tabId'));
    });
    ctx.ipc.handle('set-bounds', (payload) => {
      const args = payload as BrowserSetBoundsArgs | null;
      const tabId = str(args, 'tabId');
      const rect = args?.rect;
      if (tabId && rect && typeof rect === 'object') {
        manager.setBounds(tabId, {
          x: num(rect, 'x'),
          y: num(rect, 'y'),
          width: num(rect, 'width'),
          height: num(rect, 'height'),
        });
      }
    });
    ctx.ipc.handle('set-visible', (payload) => {
      manager.setVisible(str(payload as BrowserSetVisibleArgs, 'tabId'), bool(payload, 'visible'));
    });
    ctx.ipc.handle('navigate', (payload) => {
      const args = payload as BrowserNavigateArgs;
      manager.navigate(str(args, 'tabId'), str(args, 'url'));
    });
    ctx.ipc.handle('go-back', (payload) => {
      manager.goBack(str(payload as BrowserTabRef, 'tabId'));
    });
    ctx.ipc.handle('go-forward', (payload) => {
      manager.goForward(str(payload as BrowserTabRef, 'tabId'));
    });
    ctx.ipc.handle('reload', (payload) => {
      manager.reload(str(payload as BrowserTabRef, 'tabId'));
    });
    ctx.ipc.handle('stop', (payload) => {
      manager.stop(str(payload as BrowserTabRef, 'tabId'));
    });
    ctx.ipc.handle('point', (payload) => {
      const tabId = str(payload as BrowserPointArgs, 'tabId');
      if (bool(payload, 'on')) {
        // One of the two at a time: the Assistant's work and pointing.
        if (assistant?.isAtWork(tabId) !== true) {
          assistant?.usedByOwner(tabId);
          pointing.start(tabId);
        }
      } else {
        pointing.stop(tabId);
      }
    });
    ctx.ipc.handle('assistant', (payload) => {
      const tabId = str(payload as BrowserAssistantArgs, 'tabId');
      if (str(payload, 'action') === 'continue') {
        assistant?.goOn(tabId);
      } else if (str(payload, 'action') === 'stop') {
        assistant?.stop(tabId);
      }
    });
    ctx.ipc.handle('find', (payload) => {
      const args = payload as BrowserFindArgs;
      manager.find(
        str(args, 'tabId'),
        str(args, 'query'),
        bool(args, 'forward'),
        bool(args, 'findNext'),
        bool(args, 'matchCase'),
      );
    });
    ctx.ipc.handle('stop-find', (payload) => {
      const args = payload as BrowserStopFindArgs;
      const action = str(args, 'action');
      if (action === 'clearSelection' || action === 'keepSelection' || action === 'activateSelection') {
        manager.stopFind(str(args, 'tabId'), action);
      }
    });

    ctx.log('activated');
  },
};

export default plugin;
