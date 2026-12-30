/** Works the fields and buttons of one page: what is there, one value, one press. Whether it may is decided before (`using.ts`). */
import type { InputEvent, WebContents } from 'electron';
import type { Filling, LinksAs, Listed, Place } from '../../shared/controls.js';
import type { PageDriver } from '../driver/page-driver.js';
import { askUsing, hearUsing } from './reading-script.js';

/** So long a button may be covered or on the move, for example while a menu closes. */
const PLACE_MS = 5000;
const STEP_MS = 100;
/** What the page asks for after a step is waited for this long. */
const QUIET_MS = 8000;
/** So long after Drey began to load a page, the one before it can count as used, by nobody. A little more than Chromium's five seconds. */
const LOADING_COUNTS_MS = 5500;

export type StepFault = Exclude<Filling, 'done' | 'type' | 'press'> | 'covered' | 'missed' | 'not-taken' | 'changed';

/** Asked in the last moment: throws where the work is over; `isSame` says whether the page is still what was decided about. */
export interface LastLook {
  going(): void;
  isSame(): Promise<boolean>;
}

/** Another page inside this one would take a press before Drey sees it. The page's own styles cannot overrule this. */
// i18n-ignore: a style, not a text
const FRAMES_OFF = 'iframe, frame, fencedframe, object, embed { pointer-events: none !important; }';

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export class PageUse {
  /** Links are listed in a tab the owner released only. */
  linksAs: LinksAs | null = null;
  /** The owner is in a page inside this one; `focus`: perhaps only a script of the page is (`page/parts/frame-use.ts`). */
  usedInFrame: (how: 'focus' | 'press') => void = () => undefined;
  private next = 1;
  private working = false;
  private leading = false;
  private loadedAt = -Infinity;
  /** Where its own press is about to arrive. */
  private expected: { readonly x: number; readonly y: number } | null = null;

  constructor(
    private readonly contents: WebContents,
    private readonly driver: () => Promise<Pick<PageDriver, 'type' | 'point' | 'press' | 'quiet'>>,
  ) {}

  /** Its own letters and presses reach the page the way the owner's do. */
  get isWorking(): boolean {
    return this.working;
  }

  /** From its press until the page has done what that made it do. */
  get isLeading(): boolean {
    return this.leading;
  }

  /** Whether this is the one press it makes now; asked once per press the page gets. */
  isOwnPress({ x, y }: InputEvent & { readonly x?: number; readonly y?: number }): boolean {
    const own = this.expected;
    // The event counts in points of the screen, the page in its own.
    const zoom = this.contents.getZoomFactor();
    const isAt = (at: number | undefined, wanted: number): boolean => at === undefined || Math.abs(at - wanted * zoom) <= 1;
    if (own === null || !isAt(x, own.x) || !isAt(y, own.y)) {
      return false;
    }
    this.expected = null;
    return true;
  }

  async controls(): Promise<Listed> {
    this.hearFrames();
    const list = (await this.ask(`list(${this.next}${this.linksAs === null ? '' : `, '${this.linksAs}'`})`)) as Listed;
    const numbers = [...list.controls, ...(list.links ?? [])].map(({ id }) => Number(id.slice(1)));
    this.next = Math.max(this.next, ...numbers.map((number) => number + 1));
    return list;
  }

  /** Drey loads a page here now. Electron's `loadURL` makes the page before it count as used until the new one stands there. */
  loads(): void {
    this.loadedAt = Date.now();
  }

  /** Until he is in a frame, or the page is gone; asked for anew before each step. */
  private hearFrames(): void {
    void hearUsing(this.contents, 'dreyUsing.frameUse()').then(
      (how) => {
        if (how === 'counted' && Date.now() - this.loadedAt < LOADING_COUNTS_MS) {
          this.hearFrames();
        } else if (how === 'focus' || how === 'press' || how === 'counted') {
          this.usedInFrame(how === 'focus' ? how : 'press');
        }
      },
      () => undefined,
    );
  }

  /** The outline around the button that would be pressed; null takes it away. */
  async mark(id: string | null): Promise<void> {
    await this.ask(`mark(${JSON.stringify(id)})`).catch(() => undefined);
  }

  /** Null: the field holds the value now. */
  async fill(id: string, value: string, look: LastLook): Promise<StepFault | null> {
    const said = (await this.ask(`fill(${JSON.stringify(id)}, ${JSON.stringify(value)})`)) as Filling;
    if (said === 'press') {
      return this.press(id, look);
    }
    if (said !== 'type') {
      return said === 'done' ? null : said;
    }
    await this.work(look.going, (driver) => driver.type(value));
    return (await this.ask(`holds(${JSON.stringify(id)}, ${JSON.stringify(value)})`)) === true ? null : 'not-taken';
  }

  /** Null: the press reached it. */
  async press(id: string, { going, isSame }: LastLook): Promise<StepFault | null> {
    const place = await this.placeOf(id);
    if (typeof place === 'string') {
      return place;
    }
    const style = await this.contents.insertCSS(FRAMES_OFF, { cssOrigin: 'user' });
    let guarded = false;
    try {
      await this.ask('drawn()');
      guarded = true;
      await this.ask(`guard(${JSON.stringify(id)})`);
      // The mouse comes first: many a page changes when it does.
      await this.work(going, (driver) => driver.point(place.x, place.y));
      if (!(await isSame())) {
        return 'changed';
      }
      await this.work(going, (driver) => {
        this.leading = true;
        this.expected = place;
        return driver.press();
      });
      // A page that the press led elsewhere is gone, and with it who could say so.
      guarded = false;
      const reached = await this.ask('pressed()').catch(() => null);
      return reached === false ? 'missed' : null;
    } finally {
      this.expected = null;
      if (guarded) {
        await this.ask('pressed()').catch(() => undefined); // else it would swallow his own clicks
      }
      await this.contents.removeInsertedCSS(style).catch(() => undefined);
    }
  }

  /** Until the page has done what the last step made it do. */
  async quiet(): Promise<void> {
    try {
      await (await this.driver()).quiet(QUIET_MS);
    } finally {
      this.leading = false;
    }
  }

  private async placeOf(id: string): Promise<Place> {
    let before: Place = 'covered';
    for (let waited = 0; waited < PLACE_MS; waited += STEP_MS) {
      const now = (await this.ask(`place(${JSON.stringify(id)})`)) as Place;
      if (now === 'gone' || now === 'off' || (typeof now === 'object' && typeof before === 'object' && now.x === before.x && now.y === before.y)) {
        return now;
      }
      before = now;
      await pause(STEP_MS);
    }
    return 'covered';
  }

  /** `going` stands right before the step: he can have taken the page while it was prepared. */
  private async work(going: () => void, step: (driver: Pick<PageDriver, 'type' | 'point' | 'press'>) => Promise<void>): Promise<void> {
    const driver = await this.driver();
    going();
    this.working = true;
    try {
      await step(driver);
    } finally {
      this.working = false;
    }
  }

  private ask(code: string): Promise<unknown> {
    return askUsing(this.contents, `dreyUsing.${code}`);
  }
}
