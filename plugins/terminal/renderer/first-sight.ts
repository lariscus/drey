/**
 * The Terminal panel's first sight (req-601c): the saved tabs
 * come back with new shells, and one new terminal opens when nothing did --
 * VS Code's way. The first sight is often the owner's own call since D-185: a
 * view of the frame opens its bottom dock folded, so *New terminal* may be
 * what shows the panel. That call's terminal is the one then -- the first
 * sight opens no other -- and the call waits for what the first look brings
 * back, so the saved tabs and the requested one never race.
 */
export class FirstSight {
  /** Under way or done once the panel was seen; null before. */
  private opening: Promise<void> | null = null;
  /** A *New terminal* is waiting for the first look. */
  private requested = false;

  constructor(
    private readonly look: () => Promise<void>,
    private readonly openOne: () => Promise<void>,
    private readonly isEmpty: () => boolean,
  ) {}

  get begun(): boolean {
    return this.opening !== null;
  }

  /** The panel was seen: the first look, then one terminal when nothing came back and none was asked for. Once. */
  seen(): void {
    if (this.opening === null) {
      this.opening = this.underway();
    }
  }

  /**
   * Awaits what the first look brings back; the first sight then opens no terminal of its own. A first look that
   * failed costs the saved tabs, never the requested terminal.
   */
  async beforeRequest(): Promise<void> {
    this.requested = true;
    await (this.opening ??= this.look()).catch(() => undefined);
  }

  private async underway(): Promise<void> {
    try {
      await this.look();
    } catch (error) {
      // The saved tabs are lost for this start; an empty panel still takes a *New terminal*.
      console.error('[terminal] the saved tabs could not be read', error);
      return;
    }
    if (!this.requested && this.isEmpty()) {
      await this.openOne();
    }
  }
}
