/** One page of the Assistant as its reader uses it: load, wait, look, take the text. Everything it says is foreign. */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { WebContents } from 'electron';
import { PageDriver } from '../driver/page-driver.js';
import type { PageFacts } from './needs-you.js';

/** Any number but 0, the page's world, 999, Electron's own, and pointing's. */
const WORLD = 1177;
/** A page that does not answer in this time is stuck. */
const ANSWER_MS = 10_000;
/** After it loaded, a page builds itself; one that never stops asking is read as it stands then. */
const SETTLE_MS = 6000;
/** Every page loads within this time or counts as not loaded. */
const LOAD_MS = 30_000;
/** Text the page put together in the moment it went elsewhere is thrown away and taken again, this often. */
const TRIES = 3;

let script: Promise<string> | null = null;
const readingScript = (): Promise<string> => (script ??= readFile(path.join(__dirname, '..', '..', 'page', 'reading.js'), 'utf8'));

export type Loaded = 'loaded' | 'late' | { readonly failed: string };

async function within<T>(work: Promise<T>, most: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('no-answer')), most);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

export class TabPage {
  private driver: Promise<PageDriver> | null = null;
  private status = 0;
  /** Goes up with every page the tab shows: whether it is still the one a question was about. */
  private visit = 0;

  constructor(readonly contents: WebContents) {
    contents.on('did-navigate', (_event, _url, status) => {
      this.status = status;
      this.visit += 1;
    });
  }

  get visits(): number {
    return this.visit;
  }

  /** The driver is attached only while the Assistant works here. */
  async take(): Promise<void> {
    this.driver ??= PageDriver.attach(this.contents);
    await this.driver;
  }

  /** Also a driver that is only just attaching. */
  async letGo(): Promise<void> {
    const driver = this.driver;
    this.driver = null;
    await driver?.then(
      (one) => one.detach(),
      () => undefined,
    );
  }

  /** Loads `address`, or with null what the tab shows, again. */
  async load(address: string | null): Promise<Loaded> {
    const { contents } = this;
    const ended = this.nextEnd();
    if (address === null) {
      contents.reload();
    } else {
      void contents.loadURL(address).catch(() => undefined);
    }
    const loaded = await within(ended, LOAD_MS).catch((): Loaded => 'late');
    if (loaded === 'late' && !contents.isDestroyed()) {
      contents.stop();
    }
    return loaded;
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
    throw new Error('the page kept changing');
  }

  private async ask(code: string): Promise<unknown> {
    const reading = await readingScript();
    return within(this.contents.executeJavaScriptInIsolatedWorld(WORLD, [{ code: `${reading}\n;${code}` }]), ANSWER_MS);
  }

  private nextEnd(): Promise<Loaded> {
    const { contents } = this;
    return new Promise((resolve) => {
      const over = (how: Loaded): void => {
        contents.removeListener('did-stop-loading', stopped);
        contents.removeListener('did-fail-load', failed);
        contents.removeListener('destroyed', gone);
        contents.removeListener('render-process-gone', gone);
        resolve(how);
      };
      const stopped = (): void => over('loaded');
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
