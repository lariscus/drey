/** A menu or a dialog, which Escape closes first. */
const OVER = '[role="dialog"], [role="menu"], .plugin-modal-backdrop'; // i18n-ignore: a selector

/**
 * Escape anywhere in the chat, also after a click on its text, where no element has the focus. What has a use of its own
 * for the key comes first: it prevents its default, or it lies over the page.
 */
export function escapeIn(panel: HTMLElement, act: () => boolean): () => void {
  let pressedInside = false;
  let covered = false;
  const pressed = (event: Event): void => void (pressedInside = event.target instanceof Node && panel.contains(event.target));
  const look = (event: KeyboardEvent): void => void (covered = event.key === 'Escape' && document.querySelector(OVER) !== null);
  const key = (event: KeyboardEvent): void => {
    const { target } = event;
    const inside = target instanceof Node && (panel.contains(target) || (target === document.body && pressedInside));
    if (event.key === 'Escape' && !event.defaultPrevented && !covered && inside && act()) {
      event.preventDefault();
    }
  };
  document.addEventListener('pointerdown', pressed, true);
  // The window hears a key first and last: what lies over the page may be gone by then.
  window.addEventListener('keydown', look, true);
  window.addEventListener('keydown', key);
  return () => {
    document.removeEventListener('pointerdown', pressed, true);
    window.removeEventListener('keydown', look, true);
    window.removeEventListener('keydown', key);
  };
}
