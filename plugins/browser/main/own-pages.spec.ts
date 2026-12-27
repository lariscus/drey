import { EventEmitter } from 'node:events';
import type { WebContents } from 'electron';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TabPass } from '../../../shared/plugin-api/web-tabs.js';

/** What happens in the tab while the page is asked. */
let meanwhile: () => unknown = () => undefined;
vi.mock('./assistant/reading-script.js', () => ({ askReading: () => Promise.resolve(meanwhile()) }));
const { OwnPages } = await import('./own-pages.js');

class Contents extends EventEmitter {
  mainFrame = { url: 'https://ferries.example/trip?key=1#car', origin: 'https://ferries.example' };
  title = 'My trip';
  gone = false;
  getTitle = (): string => this.title;
  isDestroyed = (): boolean => this.gone;
  isCrashed = (): boolean => false;
  goTo(url: string): void {
    this.mainFrame = { url, origin: new URL(url).origin };
    this.emit('did-navigate', {}, url, 200);
  }
}

const HERE = 'https://ferries.example/trip?key=1#car';
const BANK = 'https://harborbank.example/accounts';
const pass = (url = HERE): TabPass => ({ url }) as unknown as TabPass;
const honest = { at: HERE, html: '<p>96 euro</p>' };
let contents: Contents;
let pages: InstanceType<typeof OwnPages>;

beforeEach(() => {
  contents = new Contents();
  meanwhile = () => honest;
  pages = new OwnPages({ pages: () => [['browser://1', contents as unknown as WebContents]] });
});

describe('the pages the owner has open', () => {
  it('are named by where the shown page stands, without a name and password', () => {
    contents.mainFrame.url = 'https://me:secret@ferries.example/trip';
    expect(pages.ownTabs()).toEqual([{ id: 'browser://1', url: 'https://ferries.example/trip', title: 'My trip' }]);
  });

  it.each([
    ['about:blank', 'null'],
    ['https://ferries.example/gone', 'null'], // the page that says that it did not load
    ['blob:https://ferries.example/1', 'https://ferries.example'],
    ['file:///C:/x.html', 'file://'],
    ['', ''],
  ])('leave out %s with the origin %s', (url, origin) => {
    contents.mainFrame = { url, origin };
    expect(pages.ownTabs()).toEqual([]);
  });

  it('hand over the text of the page the core let through', async () => {
    expect(await pages.readOwn('browser://1', pass())).toEqual({ url: HERE, title: 'My trip', html: '<p>96 euro</p>' });
    expect(contents.eventNames()).toEqual([]);
  });

  it.each<[string, () => unknown]>([
    ['another page while it is asked', () => (contents.goTo(BANK), honest)],
    ['another page and back again', () => (contents.goTo(BANK), contents.goTo(HERE), honest)],
    ['a text from a page the browser has not told of yet', () => ({ at: BANK, html: '<p>4,812.33</p>' })],
    ['another place of the same page', () => ((contents.mainFrame = { ...contents.mainFrame, url: 'https://ferries.example/other' }), honest)],
    ['a tab that is closed', () => ((contents.gone = true), honest)],
    ['an answer that is none', () => null],
  ])('hand over nothing after %s', async (_what, happens) => {
    meanwhile = happens;
    expect(await pages.readOwn('browser://1', pass())).toBeNull();
  });

  it('ask no page that stands elsewhere than the core let through', async () => {
    const asked = vi.fn(() => honest);
    meanwhile = asked;
    expect([await pages.readOwn('browser://1', pass(BANK)), await pages.readOwn('browser://2', pass())]).toEqual([null, null]);
    expect(asked).not.toHaveBeenCalled();
  });
});
