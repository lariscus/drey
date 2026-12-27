/** What of his in the page pauses the Assistant, and whether it is a press or a key: only then the page may leave. */
const HIS_INPUT: ReadonlyMap<string, 'acts' | 'moves'> = new Map([
  ...(['mouseDown', 'gestureTap', 'rawKeyDown', 'keyDown'] as const).map((type) => [type, 'acts'] as const),
  ...(['mouseWheel', 'gestureScrollBegin', 'touchStart'] as const).map((type) => [type, 'moves'] as const),
]);
export const hisInput = (type: string): 'acts' | 'moves' | undefined => HIS_INPUT.get(type);

/**
 * Where the Assistant's last step led a page of the owner's from. What the page does then is the doing of that step, and
 * it can carry off what was typed: so it stays on its site until the owner himself presses or types there, also when the
 * release is long over, and however often the page tries.
 */
export class Leash {
  private from: string | null = null;
  private to: string | null = null;

  /** The Assistant takes a step at `site`. */
  step(site: string): void {
    this.from = site;
  }

  /** Another site he said yes to, for the form that is sent now. */
  allow(site: string | null): void {
    this.to = site;
  }

  /** He pressed or typed there himself: where the page goes now is his. */
  letGo(): void {
    this.from = null;
  }

  get holds(): boolean {
    return this.from !== null;
  }

  keepsFrom(site: string): boolean {
    return this.from !== null && site !== this.from && site !== this.to;
  }

  /** What went where he said yes to is there now. */
  arrived(site: string): void {
    if (this.to !== null && site === this.to) {
      this.letGo();
    }
  }
}
