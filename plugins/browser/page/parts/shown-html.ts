/**
 * What the page shows, written as plain HTML for Drey's converter: the finished page, open shadow roots included,
 * without what is hidden, without scripts, frames and pictures' data, and without what stands in a field.
 */
import { attribute, matches, shadowOf, tagOf } from './dom.js';
import type { Typed } from './typed.js';
import { isShown } from './words.js';

const LEFT_OUT = 'script, style, noscript, template, svg, canvas, iframe, frame, object, embed, input, textarea, select, option, datalist, [contenteditable]:not([contenteditable="false" i])';
/** Some sites wrap the whole page into one form, and the converter would drop it. */
const ONLY_ITS_CONTENT = 'form, slot';
const VOID = new Set(['area', 'base', 'br', 'col', 'hr', 'img', 'link', 'meta', 'source', 'track', 'wbr']);
/** The same limit as a page read plainly. */
const MOST = 2 * 1024 * 1024;

const escaped = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const nodesOf = (node: Node): readonly Node[] => {
  const found: Node[] = [];
  const next = Object.getOwnPropertyDescriptor(Node.prototype, 'nextSibling')?.get;
  for (let at = Object.getOwnPropertyDescriptor(Node.prototype, 'firstChild')?.get?.call(node) as Node | null; at !== null; at = next?.call(at) as Node | null) {
    found.push(at);
  }
  return found;
};

/** A box that only lays out its content has no box of its own to be shown. */
const isThere = (element: Element): boolean => isShown(element, { opacityProperty: false }) || getComputedStyle(element).display === 'contents';

function attributesOf(element: Element, tag: string, links: boolean): string {
  if (tag === 'a') {
    const { href } = element as HTMLAnchorElement;
    return links && typeof href === 'string' && /^https?:/i.test(href) ? ` href="${escaped(href)}"` : '';
  }
  return ['alt', 'colspan', 'rowspan'].map((name) => ({ name, value: attribute(element, name) })).flatMap(({ name, value }) => (value === null ? [] : [` ${name}="${escaped(value)}"`])).join('');
}

/** What stands in the place of an element's children: its shadow root's, or in a slot what was put there. */
function contentOf(element: Element): readonly Node[] {
  const root = shadowOf(element);
  if (root !== null) {
    return nodesOf(root);
  }
  const given = element instanceof HTMLSlotElement ? element.assignedNodes({ flatten: true }) : [];
  return given.length > 0 ? given : nodesOf(element);
}

export function shownHtml(from: Element, typed: Typed | null, { links }: { readonly links: boolean }): string {
  const parts: string[] = [];
  let length = 0;
  const write = (part: string): void => {
    parts.push(part);
    length += part.length;
  };
  // A list of what is still to do instead of a call inside a call: a page can nest deeper than a script may.
  const open: (Node | string)[] = [from];
  while (open.length > 0 && length < MOST) {
    const at = open.pop() as Node | string;
    if (typeof at === 'string') {
      write(at);
    } else if (at instanceof Text) {
      write(escaped(CharacterData.prototype.substringData.call(at, 0, MOST)));
    } else if (at instanceof Element && !matches(at, LEFT_OUT) && typed?.elements.has(at) !== true && isThere(at)) {
      const tag = tagOf(at);
      const bare = matches(at, ONLY_ITS_CONTENT);
      write(bare ? '' : `<${tag}${attributesOf(at, tag, links)}>`);
      if (!VOID.has(tag)) {
        open.push(bare ? ' ' : `</${tag}>`, ...[...contentOf(at)].reverse());
      }
    }
  }
  return parts.join('');
}
