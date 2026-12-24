/**
 * The owner points at one element of one page (ADR-0158). Mouse and keys are taken here, before the page gets them, so
 * a click picks and never presses a button of the page. The page is asked in an isolated world its scripts cannot reach,
 * and what it answers is read as foreign data (`read-picked.ts`).
 *
 * It ends by itself: with the first click, with Escape, when the page goes elsewhere or loads again, crashes or closes.
 */
import { randomUUID } from 'node:crypto';
import type { Input, MouseInputEvent, NativeImage, WebContents } from 'electron';
import type { PickedElement } from '../../shared/pointing.js';
import type { PageScripts } from './page-scripts.js';
import { pictureOf } from './picture.js';
import { readPicked, readPlaces } from './read-picked.js';

/** Any number but 0, the page's world, and 999, Electron's own. */
const WORLD = 1158;
/** A page that does not answer in this time is stuck; pointing then ends or goes without that part. */
const ANSWER_MS = 3000;

const STEPS: Readonly<Record<string, string>> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
/** Keys that only move the page (i18n-ignore: names of keys). */
const SCROLLS = new Set(['PageUp', 'PageDown', 'Home', 'End']);

type Preventable = { preventDefault(): void };
/** What a session needs of the page's `WebContents`. */
export type PointedPage = Pick<WebContents, 'on' | 'removeListener' | 'executeJavaScript' | 'executeJavaScriptInIsolatedWorld' | 'capturePage' | 'getURL' | 'getTitle' | 'getZoomFactor' | 'focus' | 'isDestroyed'>;

export interface PointingPorts {
  scripts(): Promise<PageScripts>;
  /** Null: it ended without a pick. Called once. */
  ended(picked: PickedElement | null): void;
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
    const leaves = (details: { readonly isMainFrame: boolean }): void => {
      if (details.isMainFrame) {
        this.end();
      }
    };
    const gone = (): void => this.end();
    page.on('before-mouse-event', mouse);
    page.on('before-input-event', key);
    page.on('did-start-navigation', leaves);
    page.on('render-process-gone', gone);
    page.on('destroyed', gone);
    this.offs.push(
      () => page.removeListener('before-mouse-event', mouse),
      () => page.removeListener('before-input-event', key),
      () => page.removeListener('did-start-navigation', leaves),
      () => page.removeListener('render-process-gone', gone),
      () => page.removeListener('destroyed', gone),
    );
    this.ready = this.ports.scripts().then((scripts) => (this.over ? undefined : this.run(scripts.pointing)));
    void this.ready.catch(() => this.end());
    page.focus();
  }

  end(picked: PickedElement | null = null): void {
    if (this.over) {
      return;
    }
    this.over = true;
    this.offs.splice(0).forEach((off) => off());
    if (!this.page.isDestroyed()) {
      void this.run('dreyPointing.end()').catch(() => undefined);
    }
    this.ports.ended(picked);
  }

  private mouse(event: Preventable, input: MouseInputEvent): void {
    if (input.type === 'mouseWheel') {
      return; // he may scroll to what he is looking for
    }
    event.preventDefault();
    if (input.type === 'mouseMove' || input.type === 'mouseUp') {
      const zoom = this.page.getZoomFactor() || 1;
      this.wanted = { x: input.x / zoom, y: input.y / zoom };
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
      this.end();
    }
  }

  private async pick(): Promise<void> {
    if (this.picking || this.over) {
      return;
    }
    this.picking = true;
    try {
      const said = await this.ask('dreyPointing.take()');
      const hints = await this.hints().catch(() => '');
      const element = readPicked(said, hints, { url: this.page.getURL(), title: this.page.getTitle() });
      if (element === null) {
        return; // nothing under the mouse: he goes on pointing
      }
      const before = readPlaces(await this.ask('dreyPointing.fields()'));
      const shot = await within(this.page.capturePage()).catch(() => null);
      // Asked again: a field that moved while the picture was taken is painted over at both places.
      const after = readPlaces(await this.ask('dreyPointing.fields()'));
      if (!this.over) {
        this.end({ element, ...this.pictures(shot, element, before === null || after === null ? null : [...before, ...after]) });
      }
    } catch {
      this.end();
    } finally {
      this.picking = false;
    }
  }

  private pictures(shot: NativeImage | null, element: PickedElement['element'], fields: Parameters<typeof pictureOf>[3] | null): Pick<PickedElement, 'picture' | 'still'> {
    return shot === null || shot.isEmpty()
      ? { picture: null, still: null }
      : { still: shot.toPNG(), picture: fields === null ? null : pictureOf(shot, element.box, element.viewport.width, fields) };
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
