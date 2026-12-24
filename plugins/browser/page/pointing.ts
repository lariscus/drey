/**
 * The page's half of pointing at an element (ADR-0158). The build makes one script of it, which the main process runs in
 * an isolated world of the page: it sees the page's elements, and the page's scripts see neither its variables nor its
 * functions. It hears no input: the main process takes mouse and keys before the page does and asks here.
 */
import { bodyOf, childrenOf, elementAbove, isAttached, matches, rectOf, shadowOf } from './parts/dom.js';
import { describe } from './parts/describe.js';
import { fieldPlaces, type Place } from './parts/fields.js';
import { Outline } from './parts/outline.js';

export type PointingStep = 'up' | 'down' | 'left' | 'right';

class Pointing {
  private element: Element | null = null;
  private readonly outline = new Outline();
  private readonly follow = (): void => this.outline.show(this.element);

  constructor() {
    addEventListener('scroll', this.follow, { capture: true, passive: true });
    addEventListener('resize', this.follow);
  }

  /** The element at a point of the visible page, the innermost one of open shadow roots; a point outside: none. */
  at(x: number, y: number): void {
    let found = Document.prototype.elementFromPoint.call(document, x, y);
    for (let root = found && shadowOf(found); root; ) {
      const inner: Element | null = root.elementFromPoint(x, y);
      root = inner === null || inner === found ? null : shadowOf(inner);
      found = inner ?? found;
    }
    this.point(found);
  }

  /** By keys: to the element around it, the first one inside, or the one beside it. */
  step(to: PointingStep): void {
    const from = this.element ?? bodyOf();
    const next = this.element === null ? from : this.neighbour(from, to);
    if (next !== null) {
      Element.prototype.scrollIntoView.call(next, { block: 'nearest', inline: 'nearest' });
      this.point(next);
    }
  }

  take(): Record<string, unknown> | null {
    return this.element === null || !isAttached(this.element) ? null : describe(this.element);
  }

  /** Where the element and all fields stand, once what the page shows has caught up with what it says. */
  async places(): Promise<{ readonly box: Place; readonly fields: readonly Place[] | null } | null> {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    if (this.element === null || !isAttached(this.element)) {
      return null;
    }
    const { x, y, width, height } = rectOf(this.element);
    return { box: { x, y, width, height }, fields: fieldPlaces() };
  }

  /** Asks the page's own world where the element comes from (`hints.ts`); events are the one thing both worlds share. */
  hints(ask: string, answer: string): string {
    let said = '';
    const hear = (event: Event): void => {
      const { detail } = event as CustomEvent<unknown>;
      said = typeof detail === 'string' ? detail.slice(0, 4000) : '';
    };
    EventTarget.prototype.addEventListener.call(document, answer, hear, { once: true });
    EventTarget.prototype.dispatchEvent.call(this.element ?? document, new CustomEvent(ask, { bubbles: true, composed: true }));
    EventTarget.prototype.removeEventListener.call(document, answer, hear);
    return said;
  }

  end(): void {
    removeEventListener('scroll', this.follow, { capture: true });
    removeEventListener('resize', this.follow);
    this.outline.remove();
    this.element = null;
  }

  private point(element: Element | null): void {
    this.element = element;
    this.outline.show(element);
  }

  private neighbour(from: Element, to: PointingStep): Element | null {
    if (to === 'up') {
      return matches(from, 'body, html') ? null : elementAbove(from);
    }
    const root = shadowOf(from);
    const above = elementAbove(from);
    const list = to === 'down' ? [...(root === null ? childrenOf(from) : root.children)] : above === null ? [] : [...childrenOf(above)];
    const seen = list.filter((one) => one === from || (rectOf(one).width > 0 && rectOf(one).height > 0));
    return to === 'down' ? (seen[0] ?? null) : (seen[seen.indexOf(from) + (to === 'left' ? -1 : 1)] ?? null);
  }
}

const world = globalThis as { dreyPointing?: Pointing };
// Own only: an element with this id answers to the same name.
if (Object.hasOwn(world, 'dreyPointing')) {
  world.dreyPointing?.end();
}
world.dreyPointing = new Pointing();
