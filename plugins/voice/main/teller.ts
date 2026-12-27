/** Tells the windows of changes that come many times a second: a few times a second, one after the other, the last always. */
const PAUSE_MS = 250;

export class Teller {
  private asked = false;
  private busy = false;

  constructor(private readonly say: () => Promise<void>) {}

  tell(): void {
    this.asked = true;
    if (!this.busy) {
      this.busy = true;
      void this.work();
    }
  }

  private async work(): Promise<void> {
    while (this.asked) {
      this.asked = false;
      await this.say().catch((error: unknown) => console.warn('[voice] the windows were not told:', error));
      await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
    }
    this.busy = false;
  }
}
