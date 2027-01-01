/**
 * A card a button opens (the Details of an answer): a click toggles it, Escape and a press outside close it,
 * the focus goes into it and Escape gives it back to the button. It lives in `document.body` as a fixed overlay,
 * so nothing in the thread moves or clips it.
 */
import { placeHoverCard, type Box } from './hover-card';

/** What the card needs of its surroundings. */
export interface DetailsPlace {
  /** The visible area (the transcript's scroller) the card keeps to where it fits. */
  readonly areaOf: () => Box;
  /** Keeps browser pages back while the card is shown (`api.ui.holdOverlay`); returns the release. */
  readonly hold: (card: HTMLElement) => () => void;
}

export function attachDetailsCard(button: HTMLButtonElement, card: HTMLElement, { areaOf, hold }: DetailsPlace): void {
  card.tabIndex = -1;
  card.setAttribute('role', 'dialog');
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-expanded', 'false');
  let frame = 0;
  let release: (() => void) | undefined;

  const place = (): void => {
    const area = areaOf();
    card.style.maxWidth = `${Math.max(0, area.right - area.left)}px`;
    // offsetWidth rounds a fraction away, and the card then ends behind the window's edge.
    const { width, height } = card.getBoundingClientRect();
    const size = { width: Math.ceil(width), height: Math.ceil(height) };
    // An area too short for the card (a squeezed dock panel): the window is the area then.
    const fits = area.bottom - area.top >= size.height + 8;
    const at = placeHoverCard(button.getBoundingClientRect(), size, fits ? area : { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight });
    card.style.left = `${at.left}px`;
    card.style.top = `${at.top}px`;
  };
  const close = (): void => {
    cancelAnimationFrame(frame);
    document.removeEventListener('pointerdown', onPress, true);
    window.removeEventListener('keydown', onKey, true);
    button.setAttribute('aria-expanded', 'false');
    release?.();
    release = undefined;
    card.remove();
  };
  const inside = (target: EventTarget | null): boolean => target instanceof Node && (card.contains(target) || button.contains(target));
  const onPress = (event: Event): void => {
    if (!inside(event.target)) {
      close();
    }
  };
  const onKey = (event: KeyboardEvent): void => {
    // A card a redraw has just taken away takes no key.
    if (!button.isConnected) {
      close();
    } else if (event.key === 'Escape') {
      // His Escape closes the card and nothing behind it.
      event.preventDefault();
      event.stopPropagation();
      button.focus({ preventScroll: true });
      close();
    }
  };
  // The thread scrolls or grows under the card: it follows its button, and goes where a redraw took the button away.
  const follow = (): void => {
    if (!button.isConnected || button.hidden) {
      close();
      return;
    }
    place();
    frame = requestAnimationFrame(follow);
  };
  const open = (): void => {
    document.body.appendChild(card);
    button.setAttribute('aria-expanded', 'true');
    place();
    release = hold(card);
    card.focus({ preventScroll: true });
    document.addEventListener('pointerdown', onPress, true);
    window.addEventListener('keydown', onKey, true);
    frame = requestAnimationFrame(follow);
  };
  button.addEventListener('click', () => (card.isConnected ? close() : open()));
  // The card stands at the end of document.body, out of the tab order: Tab from the button steps into it.
  button.addEventListener('keydown', (event) => {
    if (event.key === 'Tab' && !event.shiftKey && card.isConnected) {
      event.preventDefault();
      card.focus({ preventScroll: true });
    }
  });
  card.addEventListener('keydown', (event) => {
    const last = event.shiftKey ? event.target === card : event.target === [...card.querySelectorAll('button')].pop();
    if (event.key === 'Tab' && last) {
      // Out of the card: back to the button, its place in the order; a forward Tab goes on from there.
      if (event.shiftKey) {
        event.preventDefault();
      }
      button.focus({ preventScroll: true });
      close();
    }
  });
  card.addEventListener('focusout', (event) => {
    // A null target is the window losing the focus, or a press on the card's own words: neither closes.
    if (event.relatedTarget !== null && !inside(event.relatedTarget)) {
      close();
    }
  });
}
