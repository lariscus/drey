/** How long a scrollbar stays visible after the last scroll. */
export const SCROLLBAR_LINGER_MS = 800;

/**
 * Overlay scrollbars (req-415, board *Polish* 4): a scroller shows its 6 px thumb while it
 * scrolls — this marks it `data-scrolling` for a moment — and while the pointer is over it
 * (`data-scroll-hover`, req-431). Capturing `scroll` at the document reaches every scroller,
 * base and plugin DOM alike.
 *
 * Hover is an attribute and not CSS `:hover`: Chromium does not repaint a custom scrollbar
 * when `:hover` changes, so the thumb stayed once the pointer had left through the edge or
 * the window, sometimes and not always. An attribute change restyles and repaints it.
 */
export function watchScrollActivity(doc: Document = document): void {
  watchScrollHover(doc);
  const timers = new WeakMap<Element, ReturnType<typeof setTimeout>>();
  doc.addEventListener(
    'scroll',
    (event) => {
      const target = event.target instanceof Element ? event.target : doc.documentElement;
      target.setAttribute('data-scrolling', '');
      const earlier = timers.get(target);
      if (earlier !== undefined) {
        clearTimeout(earlier);
      }
      timers.set(
        target,
        setTimeout(() => target.removeAttribute('data-scrolling'), SCROLLBAR_LINGER_MS),
      );
    },
    true,
  );
}

const HOVER_ATTRIBUTE = 'data-scroll-hover';

/** The element and its ancestors that scroll (overflow auto or scroll) — what `:hover` would have reached. */
function scrollersFrom(start: Element | null, view: Window): Set<Element> {
  const found = new Set<Element>();
  for (let node = start; node !== null; node = node.parentElement) {
    const style = view.getComputedStyle(node);
    if (/(auto|scroll)/.test(style.overflowY) || /(auto|scroll)/.test(style.overflowX)) {
      found.add(node);
    }
  }
  return found;
}

/**
 * Marks the scrollers under the pointer `data-scroll-hover` and unmarks them the moment the pointer
 * moves on, leaves the document or the window loses the pointer (`pointerout` without a target,
 * `mouseleave`, `blur`). Never leaves a mark behind.
 */
function watchScrollHover(doc: Document): void {
  const view = doc.defaultView;
  if (view === null) {
    return;
  }
  let marked = new Set<Element>();
  const set = (next: Set<Element>): void => {
    for (const node of marked) {
      if (!next.has(node)) {
        node.removeAttribute(HOVER_ATTRIBUTE);
      }
    }
    for (const node of next) {
      if (!marked.has(node)) {
        node.setAttribute(HOVER_ATTRIBUTE, '');
      }
    }
    marked = next;
  };
  doc.addEventListener('pointerover', (event) => set(scrollersFrom(event.target instanceof Element ? event.target : null, view)), true);
  doc.addEventListener('pointerout', (event) => {
    if (((event as PointerEvent).relatedTarget ?? null) === null) {
      set(new Set());
    }
  }, true);
  doc.documentElement.addEventListener('mouseleave', () => set(new Set()));
  doc.documentElement.addEventListener('pointerleave', () => set(new Set()));
  view.addEventListener('blur', () => set(new Set()));
}
