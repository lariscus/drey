/** The words of a part of the page, without what somebody typed. */
import { collapsed, elementAbove, matches } from './dom.js';
import { isInkless } from './seen.js';
import type { Typed } from './typed.js';

/** No text anybody reads on the page. */
const NO_TEXT = 'option, datalist, script, style, template, noscript';

/** `opacityProperty: false`: a part that fades in once he scrolls to it counts as shown. */
export const isShown = (element: Element, more: { readonly opacityProperty: boolean } = { opacityProperty: true }): boolean => {
  const check = (Element.prototype as { checkVisibility?: (options: object) => boolean }).checkVisibility;
  return check === undefined || check.call(element, { visibilityProperty: true, ...more });
};

/** Letters without a colour are often a copy of a field's text, there to measure it. A heading painted by its background has none either. */
function isInked(text: Text): boolean {
  const element = elementAbove(text);
  if (element === null || !isInkless(getComputedStyle(element))) {
    return true;
  }
  for (let at: Element | null = element; at !== null; at = elementAbove(at)) {
    if (getComputedStyle(at).getPropertyValue('background-clip').includes('text')) {
      return true;
    }
  }
  return false;
}

/** The visible text below `element`, at most `most` characters, without what `typed` holds; the walk ends there, however large the page is. */
export function textBelow(element: Element, most: number, typed: Typed | null): string {
  if (typed === null || typed.holds(element) || matches(element, NO_TEXT)) {
    return '';
  }
  const walker = Document.prototype.createTreeWalker.call(document, element, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, (node: Node) =>
    node instanceof Element && (typed.elements.has(node) || matches(node, NO_TEXT) || !isShown(node)) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  );
  let text = '';
  for (let node = walker.nextNode(); node !== null && text.length < most; node = walker.nextNode()) {
    if (node instanceof Text && isInked(node)) {
      text = collapsed(`${text} ${CharacterData.prototype.substringData.call(node, 0, most)}`);
    }
  }
  return text.slice(0, most);
}
