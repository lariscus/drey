/**
 * Whether what is typed into a field can be seen in the field itself. Where it cannot (a code editor keeps a tiny one, a
 * code input lies unseen over its boxes), the page draws it somewhere beside, and then all around the field counts as typed.
 */
import { childrenOf, elementAbove, matches, rectOf } from './dom.js';

const alphaOf = (color: string): number => {
  const said = color === 'transparent' ? '0' : (/^(?:rgba|hsla)\(.*,\s*([\d.e-]+%?)\)$/.exec(color)?.[1] ?? /\/\s*([\d.e-]+%?)\)$/.exec(color)?.[1] ?? '1');
  return Number.parseFloat(said) / (said.endsWith('%') ? 100 : 1);
};

/** Letters without a colour: nobody reads them there. Empty where the browser does not say. */
export const isInkless = (style: CSSStyleDeclaration): boolean =>
  alphaOf(style.color) < 0.1 || alphaOf(style.getPropertyValue('-webkit-text-fill-color')) < 0.1;

/** Neither its keys nor a mouse reach a field that is not drawn at all. */
const isDrawn = (element: Element): boolean => {
  const check = (Element.prototype as { checkVisibility?: (options: object) => boolean }).checkVisibility;
  return check === undefined || check.call(element, { visibilityProperty: true });
};

interface Edges {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

const common = (one: Edges, other: Edges): Edges => ({
  left: Math.max(one.left, other.left), top: Math.max(one.top, other.top), right: Math.min(one.right, other.right), bottom: Math.min(one.bottom, other.bottom),
});
const tooSmall = ({ left, top, right, bottom }: Edges, least: number): boolean => right - left < least || bottom - top < least;

/** Whether scrolling `area` can bring `box` into it. */
function isReachable(box: Edges, area: Edges, scroller: Element): boolean {
  const { scrollLeft, scrollTop, scrollWidth, scrollHeight } = scroller;
  const width = Math.max(scrollWidth, area.right - area.left);
  const height = Math.max(scrollHeight, area.bottom - area.top);
  const leftmost = scroller instanceof HTMLElement && getComputedStyle(scroller).direction === 'rtl' ? area.right - width : area.left;
  const all = { left: leftmost, top: area.top, right: leftmost + width, bottom: area.top + height };
  const at = { left: box.left + scrollLeft, right: box.right + scrollLeft, top: box.top + scrollTop, bottom: box.bottom + scrollTop };
  return !tooSmall(common(at, all), 4);
}

/** Of a real size, not transparent as a whole, and in a place the page shows or can be scrolled to. */
function hasPlace(element: Element): boolean {
  let box: Edges = rectOf(element);
  let opacity = 1;
  const screen = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
  for (let at: Element | null = element; at !== null; at = elementAbove(at)) {
    const style = getComputedStyle(at);
    opacity *= style.opacity === '' ? 1 : Number(style.opacity);
    if (tooSmall(box, 4) || opacity < 0.1) {
      return false;
    }
    if (matches(at, 'html')) {
      return isReachable(box, screen, at);
    }
    if (at !== element && !matches(at, 'body')) {
      const ways = `${style.overflowX} ${style.overflowY}`;
      const area = rectOf(at);
      if (/auto|scroll/.test(ways)) {
        if (!isReachable(box, area, at)) {
          return false;
        }
        box = area;
      } else if (/hidden|clip/.test(ways)) {
        box = common(box, area);
      }
    }
    if (style.position === 'fixed') {
      return !tooSmall(common(box, screen), 4) && opacity >= 0.1;
    }
  }
  return true;
}

function isSeen(field: Element): boolean {
  const style = getComputedStyle(field);
  const isCut = (style.clipPath !== '' && style.clipPath !== 'none') || (style.clip !== '' && style.clip !== 'auto') || Number.parseFloat(style.textIndent) < -100;
  return !isCut && !isInkless(style) && !(Number.parseFloat(style.fontSize) < 4) && hasPlace(field);
}

/** Words of its own beside the fields in it, also while the whole of it waits out of sight, as a closed menu does. */
function hasWords(element: Element, fields: string): boolean {
  const walker = Document.prototype.createTreeWalker.call(document, element, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, (node: Node) =>
    node instanceof Element && (matches(node, `${fields}, script, style, template, noscript`) || !isDrawn(node)) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  );
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (node instanceof Text && node.data.trim() !== '') {
      return true;
    }
  }
  return false;
}

/** What shows the words typed into `field` when the field does not: the nearest part of the page with more in it. */
export function shownAround(field: Element, fields: string): Element | null {
  if (!isDrawn(field) || (!matches(field, '[autocomplete~="one-time-code" i]') && isSeen(field))) {
    return null;
  }
  let last = field;
  for (let at = elementAbove(field); at !== null && !matches(at, 'html'); at = elementAbove(at)) {
    last = at;
    if (hasWords(at, fields) || (childrenOf(at).length > 1 && hasPlace(at))) {
      return at;
    }
  }
  return last;
}
