/**
 * A card that shows on hover and never moves or clips anything (req-443): it lives in
 * `document.body` as a fixed overlay while it shows, so the transcript's layout, its scroll height
 * (which the follow-to-bottom would chase) and its overflow are untouched. Below its anchor when there
 * is room, flipped above near the bottom, and kept inside the visible area.
 */

/** The pointer rests this long on the anchor before the card shows (Windows tooltip convention, d-152). */
export const HOVER_CARD_SHOW_DELAY_MS = 500;
/** After the pointer leaves anchor and card, the card stays this long, so it can move into the card. */
export const HOVER_CARD_HIDE_GRACE_MS = 150;

/** A box in viewport pixels. */
export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** Where the card goes: below the anchor, or above it when below would leave `area`; clamped into `area`. */
export function placeHoverCard(anchor: Box, card: { width: number; height: number }, area: Box, gap = 4): { left: number; top: number } {
  const below = anchor.bottom + gap;
  const above = anchor.top - gap - card.height;
  const top = below + card.height <= area.bottom || above < area.top ? below : above;
  const left = Math.max(area.left, Math.min(anchor.left, area.right - card.width));
  return { left, top: Math.max(area.top, Math.min(top, area.bottom - card.height)) };
}

/**
 * Wires `card` to show over `anchor` on hover and focus. `areaOf` names the visible area (the
 * transcript's scroller); the card is moved into `document.body` while it shows and back out after.
 */
export function attachHoverCard(anchor: HTMLElement, card: HTMLElement, areaOf: () => Box): void {
  card.classList.add('hover-card');
  let showTimer: ReturnType<typeof setTimeout> | undefined;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  const clearTimers = (): void => {
    clearTimeout(showTimer);
    clearTimeout(hideTimer);
    showTimer = undefined;
    hideTimer = undefined;
  };
  // A redraw can take the anchor away under the pointer (no mouseleave then): the card goes with it.
  const watch = (): void => {
    if (!card.isConnected) {
      return;
    }
    if (!anchor.isConnected) {
      card.remove();
      return;
    }
    requestAnimationFrame(watch);
  };
  const show = (): void => {
    card.style.visibility = 'hidden';
    const area = areaOf();
    // req-556: never wider than the area it shows in (a narrow dock); its rows ellipsize their values.
    card.style.maxWidth = `${Math.max(0, area.right - area.left)}px`;
    document.body.appendChild(card);
    const size = { width: card.offsetWidth, height: card.offsetHeight };
    // A scroller too short for the card (a dock panel squeezed by its neighbours): the window is the area then.
    const fits = area.bottom - area.top >= size.height + 8;
    const place = placeHoverCard(anchor.getBoundingClientRect(), size, fits ? area : { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight });
    card.style.left = `${place.left}px`;
    card.style.top = `${place.top}px`;
    card.style.visibility = '';
    requestAnimationFrame(watch);
  };
  const hide = (): void => {
    clearTimers();
    card.remove();
  };
  // Hover intent: the pointer has to rest before the card shows; leaving gives a short grace so the
  // pointer can cross into the card (it takes pointer events) without it closing.
  const hoverEnter = (): void => {
    clearTimeout(hideTimer);
    hideTimer = undefined;
    if (card.isConnected || showTimer !== undefined) {
      return;
    }
    showTimer = setTimeout(() => {
      showTimer = undefined;
      show();
    }, HOVER_CARD_SHOW_DELAY_MS);
  };
  const hoverLeave = (): void => {
    clearTimeout(showTimer);
    showTimer = undefined;
    clearTimeout(hideTimer);
    // req-851: a card the keyboard is in stays until the focus leaves it.
    if (card.contains(document.activeElement)) {
      return;
    }
    hideTimer = setTimeout(hide, HOVER_CARD_HIDE_GRACE_MS);
  };
  const inside = (target: EventTarget | null): boolean => target instanceof Node && (card.contains(target) || anchor.contains(target));
  anchor.addEventListener('mouseenter', hoverEnter);
  anchor.addEventListener('mouseleave', hoverLeave);
  card.addEventListener('mouseenter', hoverEnter);
  card.addEventListener('mouseleave', hoverLeave);
  // Keyboard focus opens it at once (no pointer to rest) and closes with the focus.
  anchor.addEventListener('focus', () => {
    clearTimers();
    show();
  });
  anchor.addEventListener('blur', (event) => {
    if (!inside(event.relatedTarget)) {
      hide();
    }
  });
  // req-851: the card lives at the end of document.body, out of the tab order — Tab from the anchor
  // steps into the card's first control, Shift+Tab inside it steps back, Tab out of it goes on from the anchor.
  anchor.addEventListener('keydown', (event) => {
    const first = card.querySelector<HTMLElement>('button, [tabindex="0"]');
    if (event.key === 'Tab' && !event.shiftKey && card.isConnected && first !== null) {
      event.preventDefault();
      first.focus();
    }
  });
  card.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      // The anchor's focus shows the card again (it already does); hide it after, the focus stays on the anchor.
      anchor.focus({ preventScroll: true });
      hide();
      return;
    }
    if (event.key === 'Tab') {
      if (event.shiftKey) {
        event.preventDefault();
      }
      // Without preventDefault the browser's Tab goes on from the anchor, the card's place in the order.
      anchor.focus({ preventScroll: true });
    }
  });
  card.addEventListener('focusout', (event) => {
    if (!inside(event.relatedTarget)) {
      hide();
    }
  });
}
