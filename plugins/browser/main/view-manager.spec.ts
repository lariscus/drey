import type { BrowserWindow } from 'electron';
import type { BrowserEvent } from '../shared/browser.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Listener = (...args: unknown[]) => void;

class FakeContents {
  readonly loaded: string[] = [];
  readonly listeners = new Map<string, Listener>();
  reload = (): void => undefined;
  loadURL(url: string): Promise<void> {
    this.loaded.push(url);
    return Promise.resolve();
  }
  on(event: string, listener: Listener): void {
    this.listeners.set(event, listener);
  }
  openWindow: (details: { url: string; postBody?: object }) => unknown = () => undefined;
  setWindowOpenHandler(handler: (details: { url: string }) => unknown): void {
    this.openWindow = handler;
  }
  isDestroyed(): boolean {
    return false;
  }
  getUserAgent(): string {
    return 'Mozilla/5.0';
  }
  setUserAgent(): void {
    // nothing to keep
  }
}

const views: FakeContents[] = [];
const mails: string[] = [];

vi.mock('electron', () => ({
  shell: { openExternal: (url: string) => (mails.push(url), Promise.resolve()) },
  app: { getPreferredSystemLanguages: () => [] },
  session: { fromPartition: () => ({ getUserAgent: () => '', setUserAgent: () => undefined, setPermissionRequestHandler: () => undefined, setPermissionCheckHandler: () => undefined }) },
  WebContentsView: class {
    readonly webContents = new FakeContents();
    constructor() {
      views.push(this.webContents);
    }
    setVisible(): void {
      // no window here
    }
    setBounds(): void {
      // nor a place in one
    }
  },
}));

const { BrowserViewManager } = await import('./view-manager.js');

function tab(url: string): { contents: FakeContents; navigate: (to: string) => void; sent: BrowserEvent[]; focusWindow: () => void } {
  const focusWindow = vi.fn();
  const sent: BrowserEvent[] = [];
  const window = { contentView: { addChildView: () => undefined }, webContents: { focus: focusWindow } } as unknown as BrowserWindow;
  const manager = new BrowserViewManager(() => window, (event) => sent.push(event), () => undefined, (key) => key);
  manager.create('browser://1', url);
  return { sent, focusWindow, contents: views[0], navigate: (to) => manager.navigate('browser://1', to) };
}

/** Whether the page may go to `url` by the way `event` stands for. */
function allowed(contents: FakeContents, event: string, url: string, isMainFrame = true): boolean {
  let prevented = false;
  contents.listeners.get(event)?.({ url, isMainFrame, preventDefault: () => (prevented = true) }, url);
  return !prevented;
}

const FOREIGN = ['file:///C:/Windows/win.ini', 'javascript:alert(1)', 'data:text/html,x', 'plugin://drawio/webapp/index.html', 'drey-asset://v1/asset/a.png', 'ms-settings:'];
/** Chromium's own PDF viewer loads the document in such a frame. */
const PDF_FRAME = 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/0b1c/index.html';

describe('BrowserViewManager addresses', () => {
  beforeEach(() => views.splice(0));

  it('loads a web address and a blank page', () => {
    const { contents, navigate } = tab('https://example.com/');
    navigate('http://localhost:3000/');
    navigate('about:blank');
    expect(contents.loaded).toEqual(['https://example.com/', 'http://localhost:3000/', 'about:blank']);
  });

  it.each(FOREIGN)('never loads %s, whoever asks', (url) => {
    const { contents, navigate } = tab(url);
    navigate(url);
    expect(contents.loaded).toEqual(['about:blank']);
  });

  it.each(['will-navigate', 'will-redirect', 'will-frame-navigate'])('%s follows the same rule', (event) => {
    const { contents } = tab('https://example.com/');
    expect(allowed(contents, event, 'https://example.org/next')).toBe(true);
    expect(allowed(contents, event, 'about:srcdoc')).toBe(true);
    for (const url of FOREIGN) {
      expect(allowed(contents, event, url), url).toBe(false);
    }
    expect(allowed(contents, event, PDF_FRAME)).toBe(false);
  });

  it('lets a frame hold the PDF viewer and what the page made itself, and nothing else', () => {
    const { contents } = tab('https://example.com/');
    const inFrame = (url: string): boolean => allowed(contents, 'will-frame-navigate', url, false);
    for (const url of ['https://example.org/', 'about:srcdoc', PDF_FRAME, 'blob:https://example.com/1', 'data:text/html,x']) {
      expect(inFrame(url), url).toBe(true);
    }
    for (const url of [...FOREIGN.filter((entry) => !entry.startsWith('data:')), 'chrome-extension://abcdefghijklmnopabcdefghijklmnop/index.html']) {
      expect(inFrame(url), url).toBe(false);
    }
  });
});

describe('BrowserViewManager and a page that does not load', () => {
  beforeEach(() => views.splice(0));

  it('reports the page, not a frame in it and not a load that was stopped', () => {
    const { contents, sent } = tab('https://example.com/');
    const fail = contents.listeners.get('did-fail-load')!;
    fail({}, -105, 'ERR_NAME_NOT_RESOLVED', 'https://ad.invalid/', false);
    fail({}, -3, 'ERR_ABORTED', 'https://example.com/', true);
    expect(sent).toEqual([]);
    fail({}, -105, 'ERR_NAME_NOT_RESOLVED', 'https://nowhere.invalid/', true);
    expect(sent).toEqual([{ tabId: 'browser://1', kind: 'failed', url: 'https://nowhere.invalid/', reason: 'ERR_NAME_NOT_RESOLVED' }]);
  });
});

describe('BrowserViewManager keys', () => {
  beforeEach(() => views.splice(0));

  it('takes Ctrl+F out of the page and focuses the window; other keys stay in it', () => {
    const { contents, sent, focusWindow } = tab('https://example.com/');
    const press = (input: object): boolean => {
      let prevented = false;
      contents.listeners.get('before-input-event')!({ preventDefault: () => (prevented = true) }, { type: 'keyDown', key: 'f', control: false, meta: false, alt: false, shift: false, ...input });
      return prevented;
    };
    expect(press({})).toBe(false);
    expect(press({ control: true, alt: true })).toBe(false);
    expect(press({ control: true, type: 'keyUp' })).toBe(false);
    expect(sent).toEqual([]);
    expect(press({ control: true })).toBe(true);
    expect(sent).toEqual([{ tabId: 'browser://1', kind: 'find-requested' }]);
    expect(focusWindow).toHaveBeenCalledOnce();
  });
});

const input = (contents: FakeContents, type: string): void => contents.listeners.get('input-event')?.({}, { type });

describe('BrowserViewManager and mail addresses', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    views.splice(0);
    mails.splice(0);
  });
  afterEach(() => vi.useRealTimers());

  it('hands a mail link to the mail program once, a new window or not', () => {
    const { contents } = tab('https://example.com/');
    input(contents, 'mouseDown');
    expect(allowed(contents, 'will-frame-navigate', 'mailto:a@example.com')).toBe(false);
    expect(allowed(contents, 'will-navigate', 'mailto:a@example.com')).toBe(false);
    expect(mails).toEqual(['mailto:a@example.com']);
    vi.advanceTimersByTime(1500);
    input(contents, 'rawKeyDown');
    contents.openWindow({ url: 'mailto:b@example.com' });
    expect(mails).toEqual(['mailto:a@example.com', 'mailto:b@example.com']);
  });

  it('starts nothing for a script: without an input in that page, long after one, or again after one', () => {
    const { contents } = tab('https://example.com/');
    const script = (): boolean => allowed(contents, 'will-frame-navigate', 'mailto:a@example.com', false);
    expect(script()).toBe(false);
    input(contents, 'mouseMove');
    script();
    expect(mails).toEqual([]);
    input(contents, 'mouseUp');
    vi.advanceTimersByTime(5000);
    script();
    expect(mails).toEqual([]);
    input(contents, 'mouseUp');
    script();
    vi.advanceTimersByTime(1500);
    script();
    expect(mails).toHaveLength(1);
  });
});

describe('BrowserViewManager and tabs with a store of their own', () => {
  beforeEach(() => views.splice(0));

  function assistantTab(ready: boolean, url: string | null = 'https://ferries.example/', leads = false) {
    const used = vi.fn();
    const sent: BrowserEvent[] = [];
    const opened: string[] = [];
    const window = { contentView: { addChildView: () => undefined, removeChildView: () => undefined }, webContents: { focus: () => undefined } } as unknown as BrowserWindow;
    const manager = new BrowserViewManager(() => window, (event) => sent.push(event), (to) => opened.push(to), (key) => key);
    manager.useStore((tabId) => tabId.startsWith('browser://assistant-'), {
      partition: 'persist:assistant-tabs',
      ready: () => Promise.resolve(ready),
      worksIn: () => false,
      leadsHere: () => leads,
      opened: () => undefined,
      closed: () => undefined,
      reasonOf: () => Promise.resolve('local'),
      usedByOwner: used,
    });
    manager.create('browser://assistant-1', url);
    return { manager, used, sent, opened, contents: views[0]! };
  }

  it('loads nothing while the store is not ready, and says so', async () => {
    const { contents, sent } = assistantTab(false);
    await vi.waitFor(() => expect(sent).toEqual([{ tabId: 'browser://assistant-1', kind: 'failed', url: 'https://ferries.example/', reason: 'gate' }]));
    expect(contents.loaded).toEqual([]);
  });

  it('counts a tab with an address and one he navigates as his, and one the Assistant opens not', async () => {
    const restored = assistantTab(true);
    await vi.waitFor(() => expect(restored.contents.loaded).toEqual(['https://ferries.example/']));
    expect(restored.used).toHaveBeenCalledTimes(1);
    const { used, manager, contents } = { ...assistantTab(true, null), contents: views[1]! };
    expect([used.mock.calls.length, contents.loaded]).toEqual([0, []]);
    manager.navigate('browser://assistant-1', 'https://ferries.example/times');
    expect(used).toHaveBeenCalledTimes(1);
  });

  it('opens no tab of his where the window came from a press of the Assistant', () => {
    const { manager, opened } = assistantTab(true, null);
    let takes = true;
    manager.useOwnWork({ opened: () => undefined, closed: () => undefined, usedByOwner: () => undefined, pausedByOwner: () => undefined, worksIn: () => false, takesWindow: () => takes });
    manager.create('browser://own', null);
    views[1]!.openWindow({ url: 'https://ferries.example/print' });
    expect(opened).toEqual([]);
    takes = false;
    views[1]!.openWindow({ url: 'https://ferries.example/print' });
    expect(opened).toHaveLength(1);
  });

  it('a reload of a tab of his only pauses the Assistant there, an address he enters is his own way', () => {
    const { manager } = assistantTab(true, null);
    const told: string[] = [];
    manager.useOwnWork({ opened: () => undefined, closed: () => undefined, usedByOwner: () => told.push('used'), pausedByOwner: () => told.push('paused'), worksIn: () => false, takesWindow: () => false });
    manager.create('browser://own', null);
    manager.reload('browser://own');
    manager.navigate('browser://own', 'https://ferries.example/times');
    expect(told).toEqual(['paused', 'used']);
  });

  it('gives the reason the store knows for a page that did not load', async () => {
    const { contents, sent } = assistantTab(true);
    contents.listeners.get('did-fail-load')!({}, -20, 'ERR_BLOCKED_BY_CLIENT', 'http://192.0.2.1/', true);
    await vi.waitFor(() => expect(sent).toContainEqual({ tabId: 'browser://assistant-1', kind: 'failed', url: 'http://192.0.2.1/', reason: 'local' }));
  });

  it('shows in the same tab what a press of the Assistant would open in a new one, but posts nothing there', async () => {
    const { contents, opened } = assistantTab(true, null, true);
    contents.openWindow({ url: 'https://ferries.example/results' });
    contents.openWindow({ url: 'https://ferries.example/paid', postBody: {} });
    await vi.waitFor(() => expect(contents.loaded).toEqual(['https://ferries.example/results']));
    expect(opened).toEqual([]);
  });

  it('opens another tab for a page only right after a press of his', () => {
    const { contents, opened } = assistantTab(true);
    contents.openWindow({ url: 'https://ferries.example/ad' });
    expect(opened).toEqual([]);
    contents.listeners.get('input-event')!({}, { type: 'mouseUp' });
    contents.openWindow({ url: 'https://ferries.example/terms' });
    expect(opened).toEqual(['https://ferries.example/terms']);
  });
});
