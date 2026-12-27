/**
 * Where the Assistant's last step led a page of the owner's from. What the page does then is the doing of that step, and
 * it can carry off what was typed: so it stays on its site until the owner himself does something there, also when the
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

  /** He did something there himself: where the page goes now is his. */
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
