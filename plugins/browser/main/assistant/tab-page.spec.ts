import { EventEmitter } from 'node:events';
import type { WebContents } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** One page of the Assistant's tabs over a browser that says what the test wants it to say. */

const drivers: { readonly leave: AbortSignal; done(driver: { detach(): Promise<void> }): void }[] = [];
vi.mock('../driver/page-driver.js', () => ({
  PageDriver: {
    attach: (_contents: unknown, leave: AbortSignal) =>
      new Promise((resolve, reject) => {
        drivers.push({ leave, done: resolve });
        leave.addEventListener('abort', () => reject(new Error('left')), { once: true });
      }),
  },
}));
const { TabPage } = await import('./tab-page.js');

class Contents extends EventEmitter {
  url = 'https://ferries.example/old';
  /** The server has not answered for the page yet. */
  waits = false;
  readonly stop = vi.fn();
  readonly loadURL = vi.fn(() => Promise.reject(new Error('ERR_ABORTED')));
  readonly reload = vi.fn();
  isDestroyed = (): boolean => false;
  isLoadingMainFrame = (): boolean => this.waits;
  getURL = (): string => this.url;
}

const ASKED = 'https://ferries.example/fares';
let contents: Contents;
let page: InstanceType<typeof TabPage>;

beforeEach(() => {
  vi.useFakeTimers();
  drivers.length = 0;
  contents = new Contents();
  page = new TabPage(contents as unknown as WebContents);
});
afterEach(() => vi.useRealTimers());

const shows = (url: string): void => {
  contents.waits = false;
  contents.url = url;
  contents.emit('did-navigate', {}, url, 200);
};

describe('TabPage: loading', () => {
  it('is loaded once the asked page stands there and is finished', async () => {
    const loaded = page.load(ASKED);
    shows(ASKED);
    contents.emit('did-stop-loading');
    expect(await loaded).toBe('loaded');
  });

  it('is not loaded where the page before stays: an empty answer, a download, another program', async () => {
    const loaded = page.load(ASKED);
    contents.emit('did-fail-load', {}, -3, 'ERR_ABORTED', ASKED, true);
    contents.emit('did-stop-loading');
    expect(await loaded).toEqual({ failed: 'no-page' });
  });

  it('does not take the end of the page before for its own', async () => {
    const loaded = page.load(ASKED);
    contents.waits = true;
    contents.emit('did-stop-loading');
    shows(ASKED);
    contents.emit('did-stop-loading');
    expect(await loaded).toBe('loaded');
    expect(page.visits).toBe(1);
  });

  it('is late with what it has, but only with the page that was asked for', async () => {
    const [old, own] = [page.load(ASKED), undefined];
    await vi.advanceTimersByTimeAsync(30_000);
    expect([await old, own]).toEqual([{ failed: 'late' }, undefined]);
    const slow = page.load(ASKED);
    shows(ASKED);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await slow).toBe('late');
    expect(contents.stop).toHaveBeenCalledTimes(2);
  });

  it('counts a place within the page it shows already', async () => {
    const loaded = page.load(`${ASKED}#prices`);
    contents.emit('did-navigate-in-page', {}, 'https://ferries.example/old#x', true);
    contents.emit('did-navigate-in-page', {}, `${ASKED}#prices`, true);
    contents.emit('did-stop-loading');
    expect(await loaded).toBe('loaded');
  });

  it('lets no page hold the tab', () => {
    const event = { preventDefault: vi.fn() };
    contents.emit('will-prevent-unload', event);
    expect(event.preventDefault).toHaveBeenCalled();
  });
});

describe('TabPage: the driver', () => {
  it('is let go at once, also while it is only attaching to a page that hangs', async () => {
    const taken = page.take().catch((error: Error) => error.message);
    expect(drivers[0]?.leave.aborted).toBe(false);
    await page.letGo();
    expect(drivers[0]?.leave.aborted).toBe(true);
    expect(await taken).toBe('left');
    void page.take().catch(() => undefined);
    expect(drivers).toHaveLength(2);
  });
});
