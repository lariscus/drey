import { screen, type BrowserWindow, type Rectangle } from 'electron';
import type { ResizeSide } from '../shared/ipc-api';

/**
 * Which vertical edge of the window moved from `before` to `after` (req-742).
 *
 * A drag of the left edge moves `x` and `width` by the same amount while the right edge stays
 * where it was; a drag of the right edge moves `width` while `x` stays. Both edges moved, or
 * neither: `none`. A corner counts as the side it is on -- its height moving with its width is
 * no sign of the system, and the owner's rule names the side he drags.
 */
export function draggedSide(before: Rectangle, after: Rectangle): ResizeSide {
  const leftMoved = after.x !== before.x;
  const rightMoved = after.x + after.width !== before.x + before.width;
  if (leftMoved === rightMoved) {
    return 'none';
  }
  return leftMoved ? 'left' : 'right';
}

/**
 * Reports, at every step of a resize, which edge of `window` the owner drags (req-742). The
 * bounds tell it while he drags. A resize nobody announced is the system's -- a snap, maximize,
 * restore -- once the platform has shown that it announces a drag (`will-resize`; Windows and
 * macOS do), and so is every change of the window's maximized state or of its screen. A step
 * that only moves the window says nothing.
 */
export function watchResizeSide(window: BrowserWindow, report: (side: ResizeSide) => void): void {
  let last = window.getBounds();
  let wasMaximized = window.isMaximized();
  let announced = false; // `will-resize` since the last step: the owner is dragging an edge
  let dragSeen = false; // the platform announces drags, so an unannounced resize is the system's

  const check = (): void => {
    const now = window.getBounds();
    const maximized = window.isMaximized();
    const resized = now.width !== last.width || now.height !== last.height;
    const otherScreen = screen.getDisplayMatching(now).id !== screen.getDisplayMatching(last).id;
    let side: ResizeSide | null = null;
    if (otherScreen) {
      side = 'none';
    } else if (resized) {
      const dragged = announced || (!dragSeen && maximized === wasMaximized);
      side = dragged ? draggedSide(last, now) : 'none';
    }
    dragSeen ||= announced;
    announced = false;
    last = now;
    wasMaximized = maximized;
    if (side !== null) {
      report(side);
    }
  };

  window.on('will-resize', (): void => {
    announced = true;
  });
  window.on('resize', check);
  window.on('move', check);
}
