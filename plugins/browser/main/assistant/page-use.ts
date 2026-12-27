/** Works the fields and buttons of one page: what is there, one value, one press. Whether it may is decided before (`using.ts`). */
import type { WebContents } from 'electron';
import type { Control, Filling, Place } from '../../shared/controls.js';
import type { PageDriver } from '../driver/page-driver.js';
import { askUsing } from './reading-script.js';

/** So long a button may be covered or on the move, for example while a menu closes. */
const PLACE_MS = 5000;
const STEP_MS = 100;
/** What the page asks for after a step is waited for this long. */
const QUIET_MS = 8000;

export type StepFault = Exclude<Filling, 'done' | 'type' | 'press'> | 'covered' | 'missed' | 'not-taken';

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export class PageUse {
  private next = 1;
  private working = false;
  private leading = false;

  constructor(
    private readonly contents: WebContents,
    private readonly driver: () => Promise<Pick<PageDriver, 'type' | 'press' | 'quiet'>>,
  ) {}

  /** Its own letters and presses reach the page the way the owner's do. */
  get isWorking(): boolean {
    return this.working;
  }

  /** From its press until the page has done what that made it do. */
  get isLeading(): boolean {
    return this.leading;
  }

  async controls(): Promise<readonly Control[]> {
    const list = (await this.ask(`list(${this.next})`)) as readonly Control[];
    const numbers = list.map(({ id }) => Number(id.slice(1)));
    this.next = Math.max(this.next, ...numbers.map((number) => number + 1));
    return list;
  }

  /** The outline around the button that would be pressed; null takes it away. */
  async mark(id: string | null): Promise<void> {
    await this.ask(`mark(${JSON.stringify(id)})`).catch(() => undefined);
  }

  /** Null: the field holds the value now. */
  async fill(id: string, value: string): Promise<StepFault | null> {
    const said = (await this.ask(`fill(${JSON.stringify(id)}, ${JSON.stringify(value)})`)) as Filling;
    if (said === 'press') {
      return this.press(id);
    }
    if (said !== 'type') {
      return said === 'done' ? null : said;
    }
    await this.work(async (driver) => driver.type(value));
    return (await this.ask(`holds(${JSON.stringify(id)}, ${JSON.stringify(value)})`)) === true ? null : 'not-taken';
  }

  /** Null: the press reached it. */
  async press(id: string): Promise<StepFault | null> {
    const place = await this.placeOf(id);
    if (typeof place === 'string') {
      return place;
    }
    this.leading = true;
    await this.ask(`guard(${JSON.stringify(id)})`);
    await this.work((driver) => driver.press(place.x, place.y));
    // A page that the press led elsewhere is gone, and with it who could say so.
    const reached = await this.ask('pressed()').catch(() => null);
    return reached === false ? 'missed' : null;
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

  private async work(step: (driver: Pick<PageDriver, 'type' | 'press'>) => Promise<void>): Promise<void> {
    const driver = await this.driver();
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
