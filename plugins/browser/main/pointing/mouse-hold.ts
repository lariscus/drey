/**
 * Pointing ended while the owner may be about to click, because the page moved on or because he clicked twice. His click
 * was meant for Drey, so for a moment the page gets neither mouse nor keys, and longer while a button is still down.
 */
import type { MouseInputEvent, WebContents } from 'electron';

const MOMENT_MS = 500;
/** A release that never comes, because the page went out of sight under the mouse, holds nothing longer than this. */
const LONGEST_MS = 5000;

/** So often it is asked whether the hold is over: nothing tells of its end while the mouse rests. */
const ASK_MS = 50;
const holds = new WeakMap<object, () => boolean>();

/** Once the page gets mouse and keys again. A press made for the page before then would reach nobody. */
export async function mouseIsFree(page: Pick<WebContents, 'isDestroyed'>): Promise<void> {
  while (!page.isDestroyed() && holds.get(page)?.() === false) {
    await new Promise((resolve) => setTimeout(resolve, ASK_MS));
  }
}

export function holdMouse(page: Pick<WebContents, 'on' | 'removeListener' | 'isDestroyed'>, pressed: boolean): void {
  if (page.isDestroyed()) {
    return;
  }
  let down = pressed;
  let until = Date.now() + MOMENT_MS;
  const last = Date.now() + LONGEST_MS;
  const release = (): void => {
    page.removeListener('before-mouse-event', mouse);
    page.removeListener('before-input-event', key);
    page.removeListener('destroyed', release);
    holds.delete(page);
  };
  const isOver = (): boolean => {
    const now = Date.now();
    const over = now >= last || (!down && now >= until);
    if (over) {
      release();
    }
    return over;
  };
  const mouse = (event: { preventDefault(): void }, { type }: MouseInputEvent): void => {
    if (type === 'mouseWheel' || isOver()) {
      return;
    }
    event.preventDefault();
    if (type === 'mouseDown') {
      down = true;
    } else if (type === 'mouseUp') {
      down = false;
      until = Date.now() + MOMENT_MS;
    }
  };
  const key = (event: { preventDefault(): void }): void => {
    if (!isOver()) {
      event.preventDefault();
    }
  };
  holds.set(page, isOver);
  page.on('before-mouse-event', mouse);
  page.on('before-input-event', key);
  page.on('destroyed', release);
}
