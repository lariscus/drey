/**
 * Where something typed or chosen can be seen: these places are painted over in the picture. A frame is one of them as a
 * whole, because nobody can look inside another site's.
 */
import { childrenOf, htmlOf, matches, rectOf, shadowOf } from './dom.js';

const FIELDS =
  'input:not([type=button], [type=submit], [type=reset], [type=image], [type=checkbox], [type=radio], [type=range], [type=color], [type=hidden]), ' +
  'textarea, select, [contenteditable]:not([contenteditable="false"]), iframe, frame, object, embed';
/** More than this and the page counts as unreadable: then there is no picture at all. */
const MOST_ELEMENTS = 60_000;

export interface Place {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Null when the page is too large to be sure of all of them. */
export function fieldPlaces(): readonly Place[] | null {
  const places: Place[] = [];
  const open: Element[] = [htmlOf()];
  for (let seen = 0; open.length > 0; seen += 1) {
    if (seen > MOST_ELEMENTS) {
      return null;
    }
    const element = open.pop() as Element;
    if (matches(element, FIELDS)) {
      // An empty field that shows its placeholder holds nothing of his.
      if (!matches(element, ':placeholder-shown')) {
        places.push(placeOf(element));
      }
      continue;
    }
    open.push(...childrenOf(element), ...(shadowOf(element) === null ? [] : [...(shadowOf(element) as ShadowRoot).children]));
  }
  return places.filter(({ x, y, width, height }) => width > 0 && height > 0 && x < innerWidth && y < innerHeight && x + width > 0 && y + height > 0);
}

/** Inside its border, so that the picture still shows how the field looks; as a whole where the page scales it. */
function placeOf(element: Element): Place {
  const { x, y, width, height } = rectOf(element);
  const style = getComputedStyle(element);
  const side = (name: string): number => Number.parseFloat(style.getPropertyValue(`border-${name}-width`)) || 0;
  if (!(element instanceof HTMLElement) || Math.abs(element.offsetWidth - width) > 1 || Math.abs(element.offsetHeight - height) > 1) {
    return { x, y, width, height };
  }
  return { x: x + side('left'), y: y + side('top'), width: width - side('left') - side('right'), height: height - side('top') - side('bottom') };
}
