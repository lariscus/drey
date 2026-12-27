/** The ring that closes around Send while a pause runs, before the message goes (SDK 1.254, `TalkLook.ring`). */
const SVG = 'http://www.w3.org/2000/svg';
/** The edge of the button, from the middle of its top on. */
const EDGE = 'M17 1h8a8 8 0 0 1 8 8v16a8 8 0 0 1-8 8H9a8 8 0 0 1-8-8V9a8 8 0 0 1 8-8z'; // i18n-ignore: a path

export class SendRing {
  private readonly ring = document.createElementNS(SVG, 'svg');
  private readonly line = document.createElementNS(SVG, 'path');

  constructor(private readonly button: HTMLElement) {
    this.ring.classList.add('send-ring');
    this.ring.setAttribute('viewBox', '0 0 34 34');
    this.ring.setAttribute('aria-hidden', 'true');
    this.line.setAttribute('d', EDGE);
    this.line.setAttribute('pathLength', '100');
    this.ring.append(this.line);
  }

  /** From 0, no ring, to 1. */
  show(share: number): void {
    if (share <= 0) {
      this.ring.remove();
      return;
    }
    this.line.setAttribute('stroke-dasharray', `${Math.min(1, share) * 100} 200`);
    if (this.ring.parentElement === null) {
      this.button.append(this.ring);
    }
  }
}
