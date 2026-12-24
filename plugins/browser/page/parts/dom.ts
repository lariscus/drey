/**
 * Reads of a foreign document from the isolated world. The page cannot change this world's functions, but it can name a
 * form field `tagName` or `getAttribute`, and then `form.tagName` is that field. So nothing here asks an element for a
 * property by name: each read goes through the prototype's own getter. The same holds for `document`, where a picture
 * named `body` takes that place.
 */

const getter = <T>(proto: object, name: string): ((of: Node) => T) => {
  const read = Object.getOwnPropertyDescriptor(proto, name)?.get;
  return (of) => read?.call(of) as T;
};

export const tagOf = (element: Element): string => getter<string>(Element.prototype, 'localName')(element);
export const parentOf = getter<Node | null>(Node.prototype, 'parentNode');
export const childrenOf = getter<HTMLCollection>(Element.prototype, 'children');
export const shadowOf = getter<ShadowRoot | null>(Element.prototype, 'shadowRoot');
export const attribute = (element: Element, name: string): string | null => Element.prototype.getAttribute.call(element, name);
export const matches = (element: Element, selector: string): boolean => Element.prototype.matches.call(element, selector);
export const rectOf = (element: Element): DOMRect => Element.prototype.getBoundingClientRect.call(element);
export const isAttached = getter<boolean>(Node.prototype, 'isConnected');
export const rootOf = (element: Element): Document | ShadowRoot => Node.prototype.getRootNode.call(element) as Document | ShadowRoot;
export const htmlOf = (): Element => getter<Element>(Document.prototype, 'documentElement')(document);
export const bodyOf = (): Element => getter<Element | null>(Document.prototype, 'body')(document) ?? htmlOf();
export const newDiv = (): HTMLDivElement => (Document.prototype.createElement as (tag: string) => Element).call(document, 'div') as HTMLDivElement;
export const findIn = (root: Document | ShadowRoot, selector: string): readonly Element[] => [
  ...(root instanceof Document ? Document.prototype : DocumentFragment.prototype).querySelectorAll.call(root, selector),
];
export const collapsed = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** The element above, out of an open shadow root into its host; null above the document's own. */
export function elementAbove(element: Element): Element | null {
  const parent = parentOf(element);
  return parent instanceof ShadowRoot ? parent.host : parent instanceof Element ? parent : null;
}

/** Text that is never read: what somebody typed or chose, and what is no text of the page. */
const UNREAD = 'input, textarea, select, option, datalist, [contenteditable]:not([contenteditable="false"]), script, style, template, noscript';

const isUnread = (element: Element): boolean => {
  for (let at: Element | null = element; at !== null; at = elementAbove(at)) {
    if (matches(at, UNREAD)) {
      return true;
    }
  }
  return false;
};

const isShown = (element: Element): boolean => {
  const check = (Element.prototype as { checkVisibility?: (options: object) => boolean }).checkVisibility;
  return check === undefined || check.call(element, { visibilityProperty: true, opacityProperty: true });
};

/** The visible text below `element`, at most `most` characters; the walk ends there, however large the page is. */
export function textBelow(element: Element, most: number): string {
  if (isUnread(element)) {
    return '';
  }
  const walker = Document.prototype.createTreeWalker.call(document, element, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, (node: Node) =>
    node instanceof Element && (matches(node, UNREAD) || !isShown(node)) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  );
  let text = '';
  for (let node = walker.nextNode(); node !== null && text.length < most; node = walker.nextNode()) {
    if (node instanceof Text) {
      text = collapsed(`${text} ${CharacterData.prototype.substringData.call(node, 0, most)}`);
    }
  }
  return text.slice(0, most);
}
