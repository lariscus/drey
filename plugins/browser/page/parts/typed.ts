/**
 * What on the page can hold something typed or chosen. Its text is never read, and its place is painted over in the
 * picture. What a page only draws, without a field and without a role that says so, cannot be told from its other text.
 */
import { childrenOf, elementAbove, htmlOf, matches, shadowOf } from './dom.js';
import { shownAround } from './seen.js';

const EDITABLE = '[contenteditable]:not([contenteditable="false" i])';
const INPUT = 'input:not([type=button], [type=submit], [type=reset], [type=image], [type=checkbox], [type=radio], [type=range], [type=color], [type=hidden])';
const ROLES = ['textbox', 'searchbox', 'combobox', 'spinbutton'].map((role) => `[role~="${role}" i]`).join(', ');
const TYPED = `${INPUT}, textarea, select, ${EDITABLE}, ${ROLES}`;
const FRAME = 'iframe, frame, object, embed';
/** More than this and the page counts as unreadable: then nothing of its text and no picture is taken. */
const MOST_ELEMENTS = 60_000;

const editContextOf = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'editContext')?.get;
const designModeOf = Object.getOwnPropertyDescriptor(Document.prototype, 'designMode')?.get;

const isField = (element: Element): boolean => matches(element, TYPED) || (element instanceof HTMLElement && (editContextOf?.call(element) ?? null) !== null);

/** A page can make a part of itself writable by style alone; the style is inherited, so only the outermost counts. */
const isWritable = (element: Element): boolean => getComputedStyle(element).getPropertyValue('-webkit-user-modify').startsWith('read-write');

export class Typed {
  private constructor(readonly elements: ReadonlySet<Element>) {}

  /** Null when the page is too large to be sure of all of them, or can be typed into as a whole. */
  static of(): Typed | null {
    if (designModeOf?.call(document) === 'on') {
      return null;
    }
    const found = new Set<Element>();
    const writable = new Set<Element>();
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
      const above = elementAbove(element);
      const within = above !== null && writable.has(above);
      if (isWritable(element)) {
        writable.add(element);
      }
      if (matches(element, FRAME)) {
        found.add(element);
      } else if (isField(element) || (writable.has(element) && !within)) {
        found.add(element);
        const shown = matches(element, '[type=file]') ? null : shownAround(element, TYPED);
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
