import { Injectable, OnDestroy } from '@angular/core';
import { NATIVE_VIEW, placeTooltip } from './tooltip-place';
import { parseTooltip } from './tooltip-text';

/** The delay before a tooltip shows. */
export const TOOLTIP_DELAY_MS = 500;

const ATTR = 'data-tooltip';
const INTERACTIVE = 'button, a, input, select, textarea, [role="button"], [tabindex]';

/** What rests in an element and so holds its `title` back: the pointer or the keyboard focus. */
type Resting = 'pointer' | 'focus';

/** Per held-back element: what still rests in it. A `title` goes back when neither does. */
interface Held {
  pointer: boolean;
  focus: boolean;
}

/**
 * The element whose hint applies under `target`: the innermost one with a
 * title. A container's own title stays quiet while the pointer is over a
 * control inside it that carries none (req-424).
 */
export function tooltipHost(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) {
    return null;
  }
  const host = target.closest<HTMLElement>(`[title], [${ATTR}]`);
  if (host === null) {
    return null;
  }
  const control = target.closest<HTMLElement>(INTERACTIVE);
  if (control !== null && control !== host && host.contains(control)) {
    return null;
  }
  return host;
}

/** The lines under the name: what waits and what runs there, each with its mark. */
function stateLines(host: HTMLElement): HTMLElement[] {
  return (['waiting', 'running'] as const).flatMap((state) => {
    const text = host.getAttribute(`data-tooltip-${state}`);
    if (text === null) {
      return [];
    }
    const line = document.createElement('div');
    line.className = 'tooltip-state';
    line.dataset['mark'] = state;
    line.textContent = text;
    return [line];
  });
}

/**
 * `target` and each of its ancestors that carries a `title`, innermost first.
 * The browser shows the first of them for whatever is under the pointer: an
 * element without a `title` takes the nearest ancestor's.
 */
function titledAncestry(target: EventTarget | null): Element[] {
  const titled: Element[] = [];
  for (let element = target instanceof Element ? target : null; element !== null; element = element.parentElement) {
    if (element.hasAttribute('title')) {
      titled.push(element);
    }
  }
  return titled;
}

/**
 * The one tooltip of the app (req-415, board *Polish* 4): the name and, dimmed
 * beside it, the shortcut, after 500 ms of hover or keyboard focus. It reads
 * the `title` of whatever is under the pointer — base and plugin DOM alike, no
 * API to learn — and holds it back while the tooltip is pending so the system
 * tooltip never shows beside it; `data-shortcut` names a shortcut explicitly,
 * a trailing `(Ctrl+B)` in the title is taken as one. `data-tooltip-waiting` and
 * `data-tooltip-running` add a line each, with the mark they name in front;
 * `data-tooltip-side="right"` puts the tooltip beside a control of the rail.
 *
 * Held back is more than the host (D-166): for as long as the pointer rests
 * somewhere, the `title` of every ancestor of that place is moved to
 * `data-tooltip` too — the browser would show the nearest one for a control
 * that carries no `title` of its own — and goes back when the pointer leaves.
 */
@Injectable({ providedIn: 'root' })
export class TooltipService implements OnDestroy {
  private node: HTMLElement | null = null;
  private anchor: HTMLElement | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private started = false;
  private readonly held = new Map<Element, Held>();
  private readonly unlisten: Array<() => void> = [];

  start(): void {
    if (this.started || typeof document === 'undefined') {
      return;
    }
    this.started = true;
    this.listen('pointerover', (event) => this.enter(event.target, 'pointer'));
    this.listen('pointerout', (event) => {
      const related = (event as PointerEvent).relatedTarget;
      this.settle('pointer', related instanceof Node ? related : null);
      this.leave(event.target, related);
    });
    this.listen('focusin', (event) => {
      const target = event.target;
      if (target instanceof HTMLElement && target.matches(':focus-visible')) {
        this.enter(target, 'focus');
      }
    });
    // Each of these four hides the drawn tooltip. A `title` held back for the
    // focus goes back with it (nothing native comes from focus). One held back
    // for the pointer goes back only when the pointer leaves: it is still there
    // after `pointerdown`, `keydown` and `scroll`, and the system's tooltip must
    // not take the drawn one's place — on a plain scroll over a control it used
    // to appear. `focusout` gives back what the focus left, unless the pointer
    // still rests there.
    for (const type of ['focusout', 'pointerdown', 'keydown', 'scroll']) {
      this.listen(type, () => this.hide());
    }
  }

  /**
   * Lets go of the document: the drawn tooltip, and every listener `start`
   * set. The app's one service lives as long as the window; a test's injector
   * ends, and a service left listening drew its own tooltip into every later
   * spec of that worker (D-228).
   */
  ngOnDestroy(): void {
    this.hide();
    for (const off of this.unlisten.splice(0)) {
      off();
    }
    this.started = false;
  }

  private listen(type: string, handler: (event: Event) => void): void {
    document.addEventListener(type, handler, true);
    this.unlisten.push(() => document.removeEventListener(type, handler, true));
  }

  private enter(target: EventTarget | null, resting: Resting): void {
    const host = tooltipHost(target);
    const stays = this.anchor !== null && (host === this.anchor || target === this.anchor);
    if (!stays) {
      this.hide();
    }
    this.settle(resting, target instanceof Node ? target : null);
    if (stays || host === null) {
      return;
    }
    const text = host.getAttribute(ATTR);
    if (text === null || text.trim() === '') {
      return;
    }
    this.anchor = host;
    this.timer = setTimeout(() => this.show(host, text), TOOLTIP_DELAY_MS);
  }

  /**
   * The pointer or the focus now rests on `target` (null: on nothing of this
   * document). What it left gets its `title` back; the titled ancestry of
   * `target` is held back for it.
   */
  private settle(resting: Resting, target: Node | null): void {
    for (const [element, held] of this.held) {
      if (held[resting] && (target === null || !element.contains(target))) {
        held[resting] = false;
        if (!held.pointer && !held.focus) {
          this.held.delete(element);
          this.giveBack(element);
        }
      }
    }
    for (const element of titledAncestry(target)) {
      const title = element.getAttribute('title');
      if (title !== null) {
        element.setAttribute(ATTR, title);
        element.removeAttribute('title');
      }
      const held = this.held.get(element) ?? { pointer: false, focus: false };
      held[resting] = true;
      this.held.set(element, held);
    }
  }

  private leave(target: EventTarget | null, next: EventTarget | null): void {
    if (this.anchor !== null && target instanceof Node && this.anchor.contains(target) && !(next instanceof Node && this.anchor.contains(next))) {
      this.hide();
    }
  }

  private show(host: HTMLElement, text: string): void {
    const { name, shortcut } = parseTooltip(text, host.getAttribute('data-shortcut'));
    const node = document.createElement('div');
    node.className = 'tooltip';
    node.setAttribute('role', 'tooltip');
    node.append(document.createTextNode(name));
    if (shortcut !== null) {
      const key = document.createElement('span');
      key.className = 'tooltip-key';
      key.textContent = shortcut;
      node.append(key);
    }
    const lines = stateLines(host);
    if (lines.length > 0) {
      node.classList.add('stated');
      node.append(...lines);
    }
    document.body.append(node);
    const rect = host.getBoundingClientRect();
    if (host.getAttribute('data-tooltip-side') === 'right') {
      node.style.left = `${rect.right + 8}px`;
      node.style.top = `${Math.max(4, Math.min(rect.top + rect.height / 2 - node.offsetHeight / 2, window.innerHeight - node.offsetHeight - 4))}px`;
      this.node = node;
      return;
    }
    const views = [...document.querySelectorAll(NATIVE_VIEW)].map((view) => view.getBoundingClientRect());
    const at = placeTooltip(rect, { width: node.offsetWidth, height: node.offsetHeight }, { width: window.innerWidth, height: window.innerHeight }, views);
    node.style.left = `${at.left}px`;
    node.style.top = `${at.top}px`;
    this.node = node;
  }

  /**
   * The drawn tooltip away. What the focus holds back goes back with it (nothing
   * native comes from focus); what the pointer holds back stays until `settle`.
   */
  private hide(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.node?.remove();
    this.node = null;
    this.anchor = null;
    for (const [element, held] of this.held) {
      held.focus = false;
      if (!held.pointer) {
        this.held.delete(element);
        this.giveBack(element);
      }
    }
  }

  /** An element no longer held back gets its `title` back — unless it has one again, or left the DOM. */
  private giveBack(element: Element): void {
    const text = element.getAttribute(ATTR);
    if (text !== null && !element.hasAttribute('title') && element.isConnected) {
      element.setAttribute('title', text);
    }
  }
}
