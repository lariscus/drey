/**
 * What on the page can hold something typed or chosen. Its text is never read, and its place is painted over in the
 * picture. What a page only draws, without a field and without a role that says so, cannot be told from its other text.
 */
import { attribute, childrenOf, elementAbove, htmlOf, matches, rectOf, shadowOf } from './dom.js';

const EDITABLE = '[contenteditable]:not([contenteditable="false" i])';
const INPUT = 'input:not([type=button], [type=submit], [type=reset], [type=image], [type=checkbox], [type=radio], [type=range], [type=color], [type=hidden])';
const ROLES = ['textbox', 'searchbox', 'combobox', 'spinbutton'].map((role) => `[role~="${role}" i]`).join(', ');
const FIELD = `${INPUT}, textarea, select, ${EDITABLE}, ${ROLES}, iframe, frame, object, embed`;
/** More than this and the page counts as unreadable: then nothing of its text and no picture is taken. */
const MOST_ELEMENTS = 60_000;

const editContextOf = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'editContext')?.get;
const designModeOf = Object.getOwnPropertyDescriptor(Document.prototype, 'designMode')?.get;

const isField = (element: Element): boolean => matches(element, FIELD) || (element instanceof HTMLElement && (editContextOf?.call(element) ?? null) !== null);

/** An input nobody sees, under boxes that show what is typed into it, as for a code sent by message. */
function isUnseen(input: Element): boolean {
  if (attribute(input, 'autocomplete')?.includes('one-time-code') === true) {
    return true;
  }
  const { width, height } = rectOf(input);
  if (matches(input, '[type=file]') || width === 0 || height === 0) {
    return false; // of no size: nobody can type into it
  }
  const { opacity, color } = getComputedStyle(input);
  return width < 4 || height < 4 || Number(opacity) < 0.1 || color === 'transparent' || /^rgba\(.*, 0(?:\.0\d*)?\)$/.test(color);
}

/** The nearest element around `input` that holds anything beside it; never the page as a whole. */
function around(input: Element): Element | null {
  for (let at = elementAbove(input); at !== null && !matches(at, 'body, html'); at = elementAbove(at)) {
    const text = [...at.childNodes].some((node) => node instanceof Text && node.data.trim() !== '');
    if (childrenOf(at).length > 1 || text) {
      return at;
    }
  }
  return null;
}

export class Typed {
  private constructor(readonly elements: ReadonlySet<Element>) {}

  /** Null when the page is too large to be sure of all of them, or can be typed into as a whole. */
  static of(): Typed | null {
    if (designModeOf?.call(document) === 'on') {
      return null;
    }
    const found = new Set<Element>();
    const open: Element[] = [htmlOf()];
    const add = (list: HTMLCollection): void => {
      for (const child of list) {
        open.push(child);
      }
    };
    for (let seen = 0; open.length > 0; seen += 1) {
      if (seen > MOST_ELEMENTS) {
        return null;
      }
      const element = open.pop() as Element;
      if (isField(element)) {
        found.add(element);
        const shown = matches(element, INPUT) && isUnseen(element) ? around(element) : null;
        if (shown !== null) {
          found.add(shown);
        }
      }
      add(childrenOf(element));
      const root = shadowOf(element);
      if (root !== null) {
        add(root.children);
      }
    }
    return new Typed(found);
  }

  /** Whether `node` is, or stands in, something typed into. */
  holds(node: Element): boolean {
    for (let at: Element | null = node; at !== null; at = elementAbove(at)) {
      if (this.elements.has(at)) {
        return true;
      }
    }
    return false;
  }
}
