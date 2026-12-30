/** One page of the Assistant as its reader uses it: load, wait, look, take the text. Everything it says is foreign. */
import type { WebContents } from 'electron';
import { PageDriver } from '../driver/page-driver.js';
import type { PageFacts } from './needs-you.js';
import { PageUse } from './page-use.js';
import { askReading, within } from './reading-script.js';

/** After it loaded, a page builds itself; one that never stops asking is read as it stands then. */
const SETTLE_MS = 6000;
/** Every page loads within this time or counts as not loaded. */
const LOAD_MS = 30_000;
/** Text the page put together in the moment it went elsewhere is thrown away and taken again, this often. */
const TRIES = 3;

export type Loaded = 'loaded' | 'late' | { readonly failed: string };

/** While something is pressed that nobody asked the owner about, no form is posted: such a request is stopped and remembered. */
export class PostedForms {
  private holding = false;
  private held = false;

  /** For the rest of this tab's life he is asked first. */
  get wasHeld(): boolean {
    return this.held;
  }

  hold(on: boolean): void {
    this.holding = on;
  }

  /** Whether this one is stopped. */
  stops(): boolean {
    this.held ||= this.holding;
    return this.holding;
  }
}

export class TabPage {
  readonly forms = new PostedForms();
  readonly use: PageUse;
  private driver: Promise<PageDriver> | null = null;
  private leaving = new AbortController();
  private status = 0;
  /** Goes up with every page the tab shows: whether it is still the one a question was about. */
  private visit = 0;

  /** `keepsAsking`: a page of his may keep him from leaving what he typed. */
  constructor(readonly contents: WebContents, { keepsAsking = false } = {}) {
    this.use = new PageUse(contents, () => this.attached());
    contents.on('did-navigate', (_event, _url, status) => {
      this.status = status;
      this.visit += 1;
    });
    if (!keepsAsking) {
      // No page keeps the tab by asking whether it may be left.
      contents.on('will-prevent-unload', (event) => event.preventDefault());
    }
  }

  get visits(): number {
    return this.visit;
  }

  /** The driver is attached only while the Assistant works here. */
  async take(): Promise<void> {
    if (this.driver === null) {
      this.leaving = new AbortController();
      this.driver = PageDriver.attach(this.contents, this.leaving.signal);
    }
    await this.driver;
  }

  /** At once, also a driver that is only just attaching: a page that hangs would let it wait. */
  async letGo(): Promise<void> {
    const driver = this.driver;
    this.driver = null;
    this.leaving.abort(new Error('left'));
    await driver?.then(
      (one) => one.detach(),
      () => undefined,
    );
  }

  /**
   * Loads `address`, or with null what the tab shows, again. A page that was there before and stays (the answer was
   * empty, a download, for another program) is none: its text would pass for the asked one's.
   */
  async load(address: string | null): Promise<Loaded> {
    const { contents } = this;
    const before = this.visit;
    const place = this.placeWithin(address);
    const isThere = (): boolean => this.visit !== before || place.isReached();
    const ended = this.nextEnd(isThere);
    if (address === null) {
      contents.reload();
    } else {
      this.use.loads();
      void contents.loadURL(address).catch(() => undefined);
    }
    const loaded = await within(ended, LOAD_MS).catch((): Loaded => 'late');
    place.forget();
    if (loaded === 'late' && !contents.isDestroyed()) {
      contents.stop();
    }
    return loaded === 'late' && !isThere() ? { failed: 'late' } : loaded;
  }

  /** `#prices` of the page that is shown already: the browser goes there without loading anything. */
  private placeWithin(address: string | null): { isReached(): boolean; forget(): void } {
    const place = address === null ? null : new URL(address).href;
    let reached = false;
    const moved = (_event: unknown, url: string, isMainFrame: boolean): void => {
      reached ||= isMainFrame && url === place;
    };
    this.contents.on('did-navigate-in-page', moved);
    return { isReached: () => reached, forget: () => void this.contents.removeListener('did-navigate-in-page', moved) };
  }

  private attached(): Promise<PageDriver> {
    return this.driver ?? Promise.reject(new Error('no-driver'));
  }

  async settled(): Promise<void> {
    await (await this.driver)?.settled(SETTLE_MS);
  }

  async facts(): Promise<PageFacts> {
    const said = (await this.ask('dreyReading.look()')) as { text?: unknown; password?: unknown } | null;
    return {
      status: this.status,
      frames: this.contents.mainFrame.framesInSubtree.map((frame) => frame.url),
      text: typeof said?.text === 'number' ? said.text : 0,
      password: said?.password === true,
    };
  }

  /** The finished page, all of it from one address. */
  async html(): Promise<{ readonly url: string; readonly title: string; readonly html: string }> {
    for (let left = TRIES; left > 0; left -= 1) {
      const before = this.visit;
      const url = this.contents.getURL();
      const html = await this.ask('dreyReading.html()');
      if (before === this.visit && typeof html === 'string') {
        return { url, title: this.contents.getTitle(), html };
      }
      await this.settled();
    }
    throw new Error('kept-changing');
  }

  private ask(code: string): Promise<unknown> {
    return askReading(this.contents, code);
  }

  private nextEnd(isThere: () => boolean): Promise<Loaded> {
    const { contents } = this;
    return new Promise((resolve) => {
      const over = (how: Loaded): void => {
        contents.removeListener('did-stop-loading', stopped);
        contents.removeListener('did-fail-load', failed);
        contents.removeListener('destroyed', gone);
        contents.removeListener('render-process-gone', gone);
        resolve(how);
      };
      const stopped = (): void => {
        if (isThere()) {
          over('loaded');
        } else if (!contents.isLoadingMainFrame()) {
          over({ failed: 'no-page' });
        } // else the page before came to its end, and the asked one is still on its way
      };
      const gone = (): void => over({ failed: 'gone' });
      const failed = (_event: unknown, code: number, reason: string, _url: string, isMainFrame: boolean): void => {
        // -3: replaced by another load, whose end still comes.
        if (isMainFrame && code !== -3) {
          over({ failed: reason });
        }
      };
      contents.on('did-stop-loading', stopped);
      contents.on('did-fail-load', failed);
      contents.on('destroyed', gone);
      contents.on('render-process-gone', gone);
    });
  }
}
