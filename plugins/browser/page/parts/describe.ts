/** What is taken of the picked element. The main process reads it as foreign data, whatever this file promises. */
import { attribute, collapsed, findIn, matches, rectOf, rootOf, tagOf, textBelow } from './dom.js';
import { selectorOf } from './selector.js';
import { sourceInAttributes } from './source-attributes.js';

const TEXT_MAX = 500;
const NAME_MAX = 200;
const STYLES = [
  'display', 'color', 'background-color', 'font-family', 'font-size', 'font-weight', 'line-height', 'text-align', 'padding', 'margin', 'gap',
  'border', 'border-radius', 'box-shadow', 'opacity',
];
/** The roles of plain HTML that a change is often about; everything else says its tag. */
const ROLES: readonly (readonly [string, string])[] = [
  ['a[href]', 'link'], ['button, input[type="button"], input[type="submit"], input[type="reset"], summary', 'button'], ['input[type="checkbox"]', 'checkbox'],
  ['input[type="radio"]', 'radio'], ['input[type="range"]', 'slider'], ['select', 'combobox'], ['input, textarea', 'textbox'], ['h1, h2, h3, h4, h5, h6', 'heading'],
  ['img', 'image'], ['nav', 'navigation'], ['main', 'main'], ['ul, ol', 'list'], ['li', 'listitem'], ['table', 'table'], ['dialog', 'dialog'], ['form', 'form'],
];
const NAMED_BY_CONTENT = 'a, button, summary, h1, h2, h3, h4, h5, h6, label, option, td, th, li, [role="button"], [role="link"], [role="tab"], [role="menuitem"]';

const inQuotes = (value: string): string => value.replace(/["\\]/g, '\\$&').replace(/[\n\r\f]/g, ' ');

const roleOf = (element: Element): string => collapsed(attribute(element, 'role') ?? '') || (ROLES.find(([selector]) => matches(element, selector))?.[1] ?? '');

/** The accessible name, short of what stands in a field: a submit button's own `value` is left to the picture. */
function nameOf(element: Element): string {
  const root = rootOf(element);
  const byId = (attribute(element, 'aria-labelledby') ?? '').split(/\s+/).filter((id) => id !== '').slice(0, 5);
  const labels = byId.flatMap((id) => findIn(root, `[id="${inQuotes(id)}"]`).slice(0, 1)).map((one) => textBelow(one, NAME_MAX));
  const id = attribute(element, 'id');
  const label = matches(element, 'input, textarea, select') ? (id === null || id === '' ? null : findIn(root, `label[for="${inQuotes(id)}"]`)[0]) ?? Element.prototype.closest.call(element, 'label') : null;
  const candidates = [
    () => labels.join(' '),
    () => attribute(element, 'aria-label') ?? '',
    () => (label === null ? '' : textBelow(label, NAME_MAX)),
    () => attribute(element, 'alt') ?? '',
    () => (matches(element, NAMED_BY_CONTENT) ? textBelow(element, NAME_MAX) : ''),
    () => attribute(element, 'title') ?? '',
    () => attribute(element, 'placeholder') ?? '',
  ];
  for (const candidate of candidates) {
    const name = collapsed(candidate().slice(0, NAME_MAX * 2));
    if (name !== '') {
      return name.slice(0, NAME_MAX);
    }
  }
  return '';
}

/** All that leaves the page about the element, except what its framework says and the picture. */
export function describe(element: Element): Record<string, unknown> {
  const { x, y, width, height } = rectOf(element);
  const computed = getComputedStyle(element);
  return {
    selector: selectorOf(element),
    tag: tagOf(element),
    role: roleOf(element),
    name: nameOf(element),
    text: textBelow(element, TEXT_MAX),
    box: { x, y, width, height },
    viewport: { width: innerWidth, height: innerHeight },
    source: sourceInAttributes(element),
    styles: Object.fromEntries(STYLES.map((name) => [name, computed.getPropertyValue(name).slice(0, 200)])),
  };
}
