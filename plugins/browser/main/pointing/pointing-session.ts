/**
 * The owner points at one element of one page (ADR-0158). Mouse and keys are taken here, before the page gets them, so
 * a click picks and never presses a button of the page. The page is asked in an isolated world its scripts cannot reach,
 * and what it answers is read as foreign data (`read-picked.ts`).
 *
 * It ends by itself: with the first click, with Escape, when the page goes elsewhere or loads again, crashes or closes.
 */
import { randomUUID } from 'node:crypto';
import type { Input, MouseInputEvent, NativeImage, WebContents } from 'electron';
import type { PickedElement, PointingClosed } from '../../shared/pointing.js';
import type { PageScripts } from './page-scripts.js';
import { closedPlaces } from './closed-roots.js';
import { holdMouse } from './mouse-hold.js';
import { pictureOf } from './picture.js';
import { readPicked, readPlaces } from './read-picked.js';

/** Any number but 0, the page's world, and 999, Electron's own. */
const WORLD = 1158;
/** A page that does not answer in this time is stuck; pointing then ends or goes without that part. */
const ANSWER_MS = 3000;
/** So often a picture is tried on a page that moves. */
const TRIES = 3;

const STEPS: Readonly<Record<string, string>> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
/** Keys that only move the page (i18n-ignore: names of keys). */
const SCROLLS = new Set(['PageUp', 'PageDown', 'Home', 'End']);

type Preventable = { preventDefault(): void };
/** What a session needs of the page's `WebContents`. */
export type PointedPage = Pick<WebContents, 'on' | 'removeListener' | 'debugger' | 'executeJavaScript' | 'executeJavaScriptInIsolatedWorld' | 'capturePage' | 'getURL' | 'getTitle' | 'getZoomFactor' | 'focus' | 'isDestroyed' | 'mainFrame'>;

export interface PointingPorts {
  scripts(): Promise<PageScripts>;
  /** Where the page's upper left corner stands on the screen. */
  origin(): { readonly x: number; readonly y: number };
  /** Why the core keeps a page closed to pointing, or null. */
  closed(address: string): Promise<PointingClosed | null>;
  /** Null: it ended without a pick. `byOwner`: he picked or pressed Escape. `closed`: the page may not be pointed at any more. Called once. */
  ended(picked: PickedElement | null, byOwner: boolean, closed?: PointingClosed): void;
}

function within<T>(work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('no-answer')), ANSWER_MS);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

export class PointingSession {
  private over = false;
  private picking = false;
  private pressed = false;
  /** The last place of the mouse not asked about yet, and the question under way: a fast mouse asks no more than the page answers. */
  private wanted: { readonly x: number; readonly y: number } | null = null;
  private looking: Promise<void> | null = null;
  private ready: Promise<unknown> = Promise.resolve();
  private readonly offs: (() => void)[] = [];

  constructor(
    private readonly page: PointedPage,
    private readonly ports: PointingPorts,
  ) {}

  start(): void {
    const { page } = this;
    const mouse = (event: Preventable, input: MouseInputEvent): void => this.mouse(event, input);
    const key = (event: Preventable, input: Input): void => this.key(event, input);
    const leaves = (details: { readonly isMainFrame: boolean; readonly isSameDocument: boolean }): void => {
      // Another place of the same page, as an app shows it: he goes on pointing.
      if (details.isMainFrame && !details.isSameDocument) {
        this.end(null, 'page');
      }
    };
    const gone = (): void => this.end(null, 'page');
    page.on('before-mouse-event', mouse);
    page.on('before-input-event', key);
    page.on('did-start-navigation', leaves);
    page.on('did-navigate', gone); // it was on its way before he began
    page.on('render-process-gone', gone);
    page.on('destroyed', gone);
    this.offs.push(
      () => page.removeListener('before-mouse-event', mouse),
      () => page.removeListener('before-input-event', key),
      () => page.removeListener('did-start-navigation', leaves),
      () => page.removeListener('did-navigate', gone),
      () => page.removeListener('render-process-gone', gone),
      () => page.removeListener('destroyed', gone),
    );
    this.ready = this.ports.scripts().then((scripts) => (this.over ? undefined : this.run(scripts.pointing)));
    void this.ready.catch(() => this.end(null, 'page'));
    page.focus();
  }

  /** `by` the owner in the page, the window (its button, another tab), or something he did not do. */
  end(picked: PickedElement | null = null, by: 'owner' | 'window' | 'page' = 'owner', closed?: PointingClosed): void {
    if (this.over) {
      return;
    }
    this.over = true;
    this.offs.splice(0).forEach((off) => off());
    if (!this.page.isDestroyed()) {
      void this.run('dreyPointing.end()').catch(() => undefined);
    }
    if (picked !== null || by === 'page') {
      holdMouse(this.page, this.pressed);
    }
    this.ports.ended(picked, by === 'owner', closed);
  }

  private mouse(event: Preventable, input: MouseInputEvent): void {
    if (input.type === 'mouseWheel') {
      return; // he may scroll to what he is looking for
    }
    event.preventDefault();
    this.pressed = input.type === 'mouseDown' || (this.pressed && input.type !== 'mouseUp');
    if (input.type === 'mouseMove' || input.type === 'mouseUp') {
      const zoom = this.page.getZoomFactor() || 1;
      // Over a frame of another site `x` and `y` count from that frame, so the place on the screen is taken.
      const { x, y } = this.ports.origin();
      this.wanted = { x: ((input.globalX ?? input.x + x) - x) / zoom, y: ((input.globalY ?? input.y + y) - y) / zoom };
      const asked = this.look();
      if (input.type === 'mouseUp' && input.button === 'left') {
        void asked.then(() => this.pick());
      }
    }
  }

  private key(event: Preventable, input: Input): void {
    if (SCROLLS.has(input.key)) {
      return;
    }
    event.preventDefault();
    if (input.type !== 'keyDown') {
      return;
    }
    const step = STEPS[input.key];
    if (input.key === 'Escape') {
      this.end();
    } else if (input.key === 'Enter' && !input.isAutoRepeat) {
      void this.pick();
    } else if (step !== undefined) {
      void this.ask(`dreyPointing.step('${step}')`).catch(() => undefined);
    }
  }

  /** Shows the element under the last place of the mouse. */
  private look(): Promise<void> {
    this.looking ??= this.askWanted().finally(() => (this.looking = null));
    return this.looking;
  }

  private async askWanted(): Promise<void> {
    try {
      while (this.wanted !== null && !this.over && !this.picking) {
        const { x, y } = this.wanted;
        this.wanted = null;
        await this.ask(`dreyPointing.at(${x}, ${y})`);
      }
    } catch {
      this.end(null, 'page');
    }
  }

  private async pick(): Promise<void> {
    if (this.picking || this.over) {
      return;
    }
    this.picking = true;
    try {
      const before = await this.ports.closed(this.page.mainFrame.url);
      if (before !== null) {
        this.end(null, 'page', before);
        return;
      }
      const said = await this.ask('dreyPointing.take()');
      const hints = await this.hints().catch(() => '');
      const element = readPicked(said, hints, { url: this.page.getURL(), title: this.page.getTitle() });
      if (element === null) {
        return; // nothing under the mouse: he goes on pointing
      }
      const pictures = await this.pictures(element);
      const showsClosed = await this.framesClosed();
      // The list may have changed since he began to point.
      const closed = await this.ports.closed(this.page.mainFrame.url);
      if (closed === null) {
        this.end({ element, ...pictures, ...(showsClosed ? { picture: null } : {}) });
      } else {
        this.end(null, 'page', closed);
      }
    } catch {
      this.end(null, 'page');
    } finally {
      this.picking = false;
    }
  }

  /** Without a picture when it is not certain where everything typed stands, on a page that keeps moving too. */
  private async pictures(element: PickedElement['element']): Promise<Pick<PickedElement, 'picture' | 'still'>> {
    let shot: NativeImage | null = null;
    for (let left = TRIES; left > 0 && !this.over; left -= 1) {
      const before = await this.places();
      shot = await within(this.page.capturePage()).catch(() => null);
      if (before === null || shot === null || shot.isEmpty()) {
        break;
      }
      // Nothing moved while it was taken, or a field could stand where nobody paints.
      if (JSON.stringify(before) === JSON.stringify(await this.places())) {
        return { still: shot.toPNG(), picture: pictureOf(shot, before.box, element.viewport.width, before.fields) };
      }
    }
    return { still: shot === null || shot.isEmpty() ? null : shot.toPNG(), picture: null };
  }

  /** Whether a frame in the page shows a site that is closed: then no picture of the page goes anywhere. */
  private async framesClosed(): Promise<boolean> {
    const inside = this.page.mainFrame.framesInSubtree.map((frame) => frame.url).filter((url) => /^(https?|blob):/i.test(url));
    return (await Promise.all(inside.map((url) => this.ports.closed(url)))).some((closed) => closed !== null);
  }

  private async places(): Promise<ReturnType<typeof readPlaces>> {
    try {
      const seen = readPlaces(await this.ask('dreyPointing.places()'));
      const closed = seen === null ? [] : await within(closedPlaces(this.page.debugger));
      return seen === null ? null : { box: seen.box, fields: [...seen.fields, ...closed] };
    } catch {
      return null;
    }
  }

  /** The page's own world is told two names nobody can guess, and answers through the isolated one, which cuts the answer. */
  private async hints(): Promise<unknown> {
    const [ask, answer] = [randomUUID(), randomUUID()].map((name) => JSON.stringify(`drey-${name}`));
    const { hints } = await this.ports.scripts();
    await within(this.page.executeJavaScript(`(() => { const DREY_ASK = ${ask}; const DREY_ANSWER = ${answer};\n${hints}\n})(); void 0`));
    return this.ask(`dreyPointing.hints(${ask}, ${answer})`);
  }

  private async ask(code: string): Promise<unknown> {
    await within(this.ready);
    return this.over ? null : this.run(code);
  }

  private run(code: string): Promise<unknown> {
    return within(this.page.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]));
  }
}
