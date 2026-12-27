/** When the user last did something in this window: a key or a button he pressed. */
const PRESSES = ['pointerdown', 'keydown'] as const;

export class Hand {
  last = 0;
  private readonly press = (): void => void (this.last = Date.now());

  constructor() {
    PRESSES.forEach((name) => document.addEventListener(name, this.press, true));
  }

  off(): void {
    PRESSES.forEach((name) => document.removeEventListener(name, this.press, true));
  }
}
