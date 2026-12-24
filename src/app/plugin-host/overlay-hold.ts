/** Whether the element is drawn at all: neither it nor what it stands in is `display: none` (a folded dock). */
function drawn(element: HTMLElement): boolean {
  for (let at: HTMLElement | null = element; at !== null; at = at.parentElement) {
    if (getComputedStyle(at).display === 'none') {
      return false;
    }
  }
  return true;
}

/**
 * Holds the overlay guard while `element` is shown (`api.ui.holdOverlay`): browser pages are native views painted above
 * the whole window, so a menu can lie behind one (ADR-0042). Bound to the element because a menu goes in more ways than
 * through its own close: the next menu removes it, the panel it stands in is redrawn, or its dock is folded away (then
 * `folded` is true: the element is still on the page and would come back with the dock).
 */
export function holdWhileShown(element: HTMLElement, acquire: () => () => void, onEnd: (folded: boolean) => void = () => undefined): () => void {
  const release = acquire();
  let ended = false;
  let wasDrawn = drawn(element);
  const end = (folded = false): void => {
    if (ended) {
      return;
    }
    ended = true;
    seen.disconnect();
    release();
    onEnd(folded);
  };
  const seen = new MutationObserver(() => {
    if (!element.isConnected || element.hidden) {
      end();
    } else if (drawn(element)) {
      wasDrawn = true;
    } else if (wasDrawn) {
      end(true);
    }
  });
  seen.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'class', 'style'] });
  return () => end();
}
