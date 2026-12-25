/** An installer that waits for somebody to press its buttons takes longer than one that only copies. */
export const UPDATE_WAIT_MS = 30 * 60_000;

/**
 * An update of Drey is being installed, and the service goes on without one: nobody counts as gone, and no window process
 * is started, since a program that starts in Drey's folder now stands in the installer's way. It is over when a Drey
 * comes back, or when the time is up.
 */
export class UpdateWait {
  private until: number | null = null;

  constructor(
    /** The wait begins or ends. */
    private readonly changed: (waiting: boolean) => void,
    private readonly now: () => number = Date.now,
  ) {}

  announce(): void {
    this.until = this.now() + UPDATE_WAIT_MS;
    this.changed(true);
  }

  /** A Drey connected, and it is the only one: the one that announced the update has left. */
  came(dreys: number): void {
    if (dreys === 1) {
      this.end();
    }
  }

  get waiting(): boolean {
    if (this.until !== null && this.now() >= this.until) {
      this.end();
    }
    return this.until !== null;
  }

  private end(): void {
    if (this.until !== null) {
      this.until = null;
      this.changed(false);
    }
  }
}
