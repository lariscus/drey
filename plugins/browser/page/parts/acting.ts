/**
 * Works one field or button of a page. Letters and presses come from the browser, as a person's would; this half puts
 * the field in place for them, and while a button is pressed it lets the press reach that button and nothing else.
 */
import type { Filling, Place } from '../../shared/controls.js';
import { collapsed, elementAbove, matches, rectOf, shadowOf } from './dom.js';
import { controlOf, isTicked, kindOf, labelOfOption, optionsOf, shownPart, textIn } from './controls.js';
import { Outline } from './outline.js';
import { wrote } from './written.js';

const PRESSES = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'] as const;
const DRAWN_MS = 200;
const isOff = (element: Element): boolean => matches(element, ':disabled, [aria-disabled="true" i], [readonly]');

function put(element: Element, name: 'value' | 'selectedIndex', value: string | number): void {
  const proto = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, name)?.set?.call(element, value);
  for (const type of ['input', 'change']) {
    EventTarget.prototype.dispatchEvent.call(element, new Event(type, { bubbles: true, composed: true }));
  }
}

function choose(element: Element, value: string): Filling {
  const wanted = collapsed(value).toLowerCase();
  // By what he reads, never by a value behind it; of two that read the same nobody knows which is meant.
  const fits = optionsOf(element).filter((option) => labelOfOption(option).toLowerCase() === wanted);
  if (fits.length !== 1 || matches(fits[0]!, ':disabled')) {
    return 'no-option';
  }
  put(element, 'selectedIndex', optionsOf(element).indexOf(fits[0]!));
  return 'done';
}

export function fill(id: string, value: string): Filling {
  const element = controlOf(id);
  if (element === null || shownPart(element) === null) {
    return 'gone';
  }
  if (isOff(element)) {
    return 'off';
  }
  const kind = kindOf(element);
  if (kind === 'choice') {
    return choose(element, value);
  }
  if (kind === 'tick') {
    return value !== 'yes' && value !== 'no' ? 'bad-value' : isTicked(element) === (value === 'yes') ? 'done' : 'press';
  }
  if (kind === 'date' || kind === 'number' || matches(element, 'input[type=color i]')) {
    put(element, 'value', value);
    const isSet = textIn(element) === value;
    if (isSet) {
      wrote(element, value);
    }
    return isSet ? 'done' : 'bad-value';
  }
  HTMLElement.prototype.focus.call(element);
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    (element instanceof HTMLInputElement ? HTMLInputElement : HTMLTextAreaElement).prototype.select.call(element as never);
  } else {
    getSelection()?.selectAllChildren(element);
  }
  return 'type';
}

/** Whether the letters arrived. */
export const holds = (id: string, value: string): boolean => {
  const element = controlOf(id);
  const now = element === null ? null : textIn(element);
  const isThere = now !== null && collapsed(now) === collapsed(value);
  if (isThere) {
    wrote(element!, now);
  }
  return isThere;
};

function innermostAt(x: number, y: number): Element | null {
  let found = Document.prototype.elementFromPoint.call(document, x, y);
  for (let root = found && shadowOf(found); root; ) {
    const inner: Element | null = root.elementFromPoint(x, y);
    root = inner === null || inner === found ? null : shadowOf(inner);
    found = inner ?? found;
  }
  return found;
}

function isWithin(node: Element | null, element: Element): boolean {
  for (let at = node; at !== null; at = elementAbove(at)) {
    if (at === element) {
      return true;
    }
  }
  return false;
}

/** Where to press it, once it is in view and nothing lies over it. */
export function place(id: string): Place {
  const element = controlOf(id);
  const part = element === null ? null : shownPart(element);
  if (element === null || part === null) {
    return 'gone';
  }
  if (isOff(element)) {
    return 'off';
  }
  Element.prototype.scrollIntoView.call(part, { block: 'center', inline: 'nearest', behavior: 'instant' });
  const { x, y, width, height } = rectOf(part);
  const at = { x: Math.round(x + width / 2), y: Math.round(y + height / 2) };
  return isWithin(innermostAt(at.x, at.y), part) ? at : 'covered';
}

/** A page can move in the last moment: then the press goes nowhere rather than to what stands there now. */
class Guard {
  private hit = false;
  private readonly part: Element | null;
  private readonly hear = (event: Event): void => {
    const [target] = event.composedPath();
    const element = target instanceof Element ? target : null;
    // A press on a label is passed on to its field.
    if (this.part !== null && (isWithin(element, this.part) || element === this.element)) {
      this.hit ||= event.type === 'click';
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  constructor(private readonly element: Element | null) {
    this.part = element === null ? null : shownPart(element);
    PRESSES.forEach((type) => addEventListener(type, this.hear, { capture: true }));
  }

  end(): boolean {
    PRESSES.forEach((type) => removeEventListener(type, this.hear, { capture: true }));
    return this.hit;
  }
}

/** This script runs anew at each call; what it holds on to stands here. */
const world = globalThis as { dreyActing?: { guard: Guard | null; outline: Outline } };
if (!Object.hasOwn(world, 'dreyActing')) {
  world.dreyActing = { guard: null, outline: new Outline() };
}
const held = world.dreyActing!;

export function guard(id: string): void {
  held.guard?.end();
  held.guard = new Guard(controlOf(id));
}

/** Whether the press reached it; null on a page that has no press to tell of. */
export function pressed(): boolean | null {
  const hit = held.guard?.end() ?? null;
  held.guard = null;
  return hit;
}

/** Once the page was drawn anew, so that a change of style holds for the mouse; a page out of sight draws nothing. */
export const drawn = (): Promise<void> =>
  new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    setTimeout(resolve, DRAWN_MS);
  });

/** Outlines the button that would be pressed; null takes the outline away. */
export function mark(id: string | null): void {
  const element = id === null ? null : controlOf(id);
  const part = element === null ? null : shownPart(element);
  if (part === null) {
    held.outline.remove();
    return;
  }
  Element.prototype.scrollIntoView.call(part, { block: 'nearest', behavior: 'instant' });
  held.outline.show(part);
}
