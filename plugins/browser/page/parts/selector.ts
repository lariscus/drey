/** A CSS selector that finds the element again: its test id or its own id where the page gave one, else the way down from one. */
import { attribute, matches, parentOf, childrenOf, findIn, rootOf, tagOf } from './dom.js';

const TEST_IDS = ['data-testid', 'data-test-id', 'data-test', 'data-cy'];
/** Deeper than any page is; a longer way is cut and the selector then starts somewhere inside. */
const MOST_STEPS = 60;
/** Ids a framework counts up: they change with the next build or reload. */
const COUNTED_ID = /\d{3,}|^:|^(?:ember|radix-|mat-|cdk-|headlessui-|react-aria)/;

const quoted = (value: string): string => `"${value.replace(/["\\]/g, '\\$&').replace(/[\n\r\f]/g, ' ')}"`;

const named = (element: Element): string | null => {
  for (const name of TEST_IDS) {
    const value = attribute(element, name);
    if (value !== null && value !== '' && value.length <= 80) {
      return `[${name}=${quoted(value)}]`;
    }
  }
  const id = attribute(element, 'id');
  return id !== null && id !== '' && id.length <= 80 && !COUNTED_ID.test(id) ? `[id=${quoted(id)}]` : null;
};

const isOnly = (element: Element, selector: string): boolean => {
  const found = findIn(rootOf(element), selector);
  return found.length === 1 && found[0] === element;
};

const step = (element: Element): string => {
  const tag = tagOf(element).replace(/[^\w-]/g, '\\$&');
  const parent = parentOf(element);
  const alike = parent instanceof Element ? [...childrenOf(parent)].filter((one) => tagOf(one) === tagOf(element)) : [];
  return alike.length > 1 ? `${tag}:nth-of-type(${alike.indexOf(element) + 1})` : tag;
};

function withinRoot(element: Element): string {
  const steps: string[] = [];
  let at: Node | null = element;
  while (at instanceof Element && steps.length < MOST_STEPS) {
    const own = named(at);
    if (own !== null && isOnly(at, own)) {
      return [own, ...steps].join(' > ');
    }
    steps.unshift(step(at));
    if (matches(at, 'body')) {
      break;
    }
    at = parentOf(at);
  }
  return steps.join(' > ');
}

/** ` >>> ` stands where the way goes into an open shadow root, which no plain selector crosses. */
export function selectorOf(element: Element): string {
  const parts: string[] = [];
  for (let at: Element | null = element; at !== null; ) {
    parts.unshift(withinRoot(at));
    const root: Document | ShadowRoot = rootOf(at);
    at = root instanceof ShadowRoot ? root.host : null;
  }
  return parts.join(' >>> ');
}

