/**
 * The outline around the element under the mouse. It has to stand in the page, because a page is painted above the whole
 * window; it is one node in a closed shadow root that takes no pointer, and it lies in the top layer, above a dialog.
 */
import { htmlOf, isAttached, newDiv, rectOf } from './dom.js';

const set = (element: HTMLElement, styles: Readonly<Record<string, string>>): void => {
  for (const [name, value] of Object.entries(styles)) {
    element.style.setProperty(name, value, 'important');
  }
};

export class Outline {
  private readonly host = newDiv();
  private readonly frame = newDiv();

  constructor() {
    set(this.host, { all: 'initial', position: 'fixed', inset: '0', width: '100%', height: '100%', margin: '0', padding: '0', border: '0', background: 'transparent', overflow: 'hidden', 'pointer-events': 'none', 'z-index': '2147483647' });
    // Two lines, a dark and a light one, so that it shows on every page.
    set(this.frame, { position: 'absolute', display: 'none', 'box-sizing': 'border-box', border: '2px solid #1a73e8', outline: '1px solid #ffffff', 'border-radius': '2px' });
    this.host.setAttribute('aria-hidden', 'true');
    this.host.setAttribute('data-drey-pointing', ''); // known to `closed-roots.ts`
    this.host.attachShadow({ mode: 'closed' }).append(this.frame);
  }

  show(element: Element | null): void {
    if (element === null) {
      set(this.frame, { display: 'none' });
      return;
    }
    if (!isAttached(this.host)) {
      Element.prototype.append.call(htmlOf(), this.host);
      this.host.popover = 'manual';
      this.host.showPopover?.();
    }
    const { x, y, width, height } = rectOf(element);
    set(this.frame, { display: 'block', left: `${x - 3}px`, top: `${y - 3}px`, width: `${width + 6}px`, height: `${height + 6}px` });
  }

  remove(): void {
    this.host.remove();
  }
}
