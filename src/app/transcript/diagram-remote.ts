/**
 * Whether the drawing of an answer's diagram would load an address once it stands in the app's page. An answer loads
 * nothing from the network: the address may carry what the model read. While Mermaid draws, nothing can load
 * (`diagram-frame.ts`); this looks at what comes out of it, which the page would load. A link to click loads nothing
 * by itself and stays. Only places that load are looked at, never a label, whatever it says.
 */

/** `\75 rl(` as CSS reads it: up to six digits and one space, or the escaped character itself. */
const readCssEscapes = (text: string): string =>
  text.replace(/\\(?:([0-9a-f]{1,6})\s?|([^\n0-9a-f]))/gi, (_all, hex: string | undefined, plain: string | undefined) => {
    const code = hex === undefined ? 0 : parseInt(hex, 16);
    return hex === undefined ? (plain ?? '') : code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });

const withoutComments = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, '');

/** What a style loads an address with; `url(#marker)` stays inside the drawing, `data:` holds its picture itself. */
const CSS_LOADS = /url\s*\(\s*["']?\s*(?!["'\s#]|data:)|image-set\s*\(|\bimage\s*\(|\bsrc\s*\(|@import|@font-face/i;

/** Tags that load, or change what the page loads, by standing there; `source` offers a picture for another window size. */
const LOADING_TAGS = new Set(['script', 'link', 'meta', 'base', 'iframe', 'object', 'embed', 'source']);
/** A list of pictures for other sizes and zooms: one of them may be an address, whatever the first is. No diagram has one. */
const LOADING_LISTS = new Set(['srcset', 'imagesrcset']);
const LOADING_ATTRIBUTES = new Set(['src', 'href', 'xlink:href', 'poster', 'data', 'background']);
/** Attributes CSS reads as a style of its own. */
const STYLE_ATTRIBUTES = new Set(['style', 'fill', 'stroke', 'filter', 'mask', 'clip-path', 'cursor', 'marker', 'marker-start', 'marker-mid', 'marker-end']);
/** An animation sets the attribute it names to these. */
const ANIMATED = new Set(['to', 'from', 'by', 'values']);

const isAddress = (value: string): boolean => !/^\s*(?:$|#|data:)/i.test(value);
const styleLoads = (css: string): boolean => [css, readCssEscapes(css), readCssEscapes(withoutComments(css))].some((text) => CSS_LOADS.test(withoutComments(text)));

function attributeLoads(node: Element, name: string, value: string): boolean {
  if (LOADING_LISTS.has(name)) {
    return true;
  }
  if (LOADING_ATTRIBUTES.has(name)) {
    return node.tagName.toLowerCase() !== 'a' && isAddress(value);
  }
  if (ANIMATED.has(name) && node.hasAttribute('attributeName')) {
    return /href|src/i.test(node.getAttribute('attributeName') ?? '') || styleLoads(value);
  }
  return STYLE_ATTRIBUTES.has(name) && styleLoads(value);
}

function nodeLoads(node: Element): boolean {
  const tag = node.tagName.toLowerCase();
  if (LOADING_TAGS.has(tag) || (tag === 'style' && styleLoads(node.textContent ?? ''))) {
    return true;
  }
  return [...node.attributes].some((attribute) => attributeLoads(node, attribute.name.toLowerCase(), attribute.value));
}

/** Whether the drawing `svg` would load an address once it is shown. Read in a document of its own, where nothing loads. */
export function drawingLoads(svg: string): boolean {
  return [...new DOMParser().parseFromString(svg, 'text/html').querySelectorAll('*')].some(nodeLoads);
}
