/**
 * Where something typed or chosen can be seen: these places are painted over in the picture. A frame is one of them as a
 * whole, because nobody can look inside another site's.
 */
import { childrenOf, matches, rectOf } from './dom.js';
import { Typed } from './typed.js';

export interface Place {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Null when nobody can be sure of all of them. */
export function fieldPlaces(): readonly Place[] | null {
  const typed = Typed.of();
  if (typed === null) {
    return null;
  }
  // An empty field that shows its placeholder holds nothing of his.
  const places = [...typed.elements].flatMap((element) => (matches(element, ':placeholder-shown') ? [] : placesOf(element)));
  return places.filter(({ x, y, width, height }) => width > 0 && height > 0 && x < innerWidth && y < innerHeight && x + width > 0 && y + height > 0);
}

/** The field itself, and what stands in it, which can reach over its edge. */
function placesOf(element: Element): readonly Place[] {
  if (childrenOf(element).length === 0 && !matches(element, '[contenteditable], [role]')) {
    return [placeOf(element)];
  }
  const content = document.createRange();
  content.selectNodeContents(element);
  const { x, y, width, height } = content.getBoundingClientRect();
  return [placeOf(element), { x, y, width, height }];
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
