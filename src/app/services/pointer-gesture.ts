/** What a line that is being dragged does: at every move, and once when it is let go. */
export interface PointerGesture {
  /** The cursor of the whole window while the drag lasts. */
  readonly cursor: 'col-resize' | 'row-resize';
  move(event: PointerEvent): void;
  end(): void;
}

/**
 * Follows a press on a line that resizes (a dock's edge, the lines between panels and between columns) until the
 * button is up. Frames take no mouse meanwhile (`.resizing`, styles.css): the PDF viewer is a process of its own and
 * would swallow the moves and the release, the captured pointer notwithstanding. A release that is
 * lost outside the window (Alt-Tab, a devtools pause) ends the drag with the window's focus.
 */
export function followPointer(event: PointerEvent, gesture: PointerGesture): void {
  const line = event.target as HTMLElement;
  line.setPointerCapture?.(event.pointerId);
  document.body.style.cursor = gesture.cursor;
  document.body.style.userSelect = 'none';
  document.body.classList.add('resizing');
  const ends = ['pointerup', 'pointercancel', 'blur'] as const;
  const move = (ev: PointerEvent): void => gesture.move(ev);
  const end = (): void => {
    line.releasePointerCapture?.(event.pointerId);
    window.removeEventListener('pointermove', move);
    ends.forEach((name) => window.removeEventListener(name, end));
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    document.body.classList.remove('resizing');
    gesture.end();
  };
  window.addEventListener('pointermove', move);
  ends.forEach((name) => window.addEventListener(name, end));
}
