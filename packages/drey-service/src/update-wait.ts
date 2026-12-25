/** Nothing waits longer than this, whatever the installer does. */
export const UPDATE_WAIT_MS = 30 * 60_000;
/** An update is announced and no installer has named itself: it was not started, or it cannot say so. */
export const NO_INSTALLER_MS = 5 * 60_000;
/** The installer has ended: the new Drey is on its way, or somebody cancelled. */
export const INSTALLER_GONE_MS = 2 * 60_000;

export interface UpdateWaitDeps {
  /** The wait begins or ends. */
  readonly changed: (waiting: boolean) => void;
  /** How many Dreys are connected. */
  readonly dreys: () => number;
  readonly alive: (pid: number) => boolean;
  readonly now?: () => number;
}

/**
 * An update of Drey is being installed, and the service goes on without one: nobody counts as gone, and no window process
 * is started, since a program that starts in Drey's folder now stands in the installer's way. While the installer runs
 * the wait goes on. Without one it ends as soon as a Drey is there, or a short time later.
 */
export class UpdateWait {
  private until: number | null = null;
  private installer: number | null = null;

  constructor(private readonly deps: UpdateWaitDeps) {}

  /** `installer`: its process; null when Drey announces, before it has started one. */
  announce(installer: number | null): void {
    this.installer = installer;
    this.until = this.now() + (installer === null ? NO_INSTALLER_MS : UPDATE_WAIT_MS);
    this.deps.changed(true);
  }

  /** A Drey connected. The one that announced the update was connected before, so this is one to go on with. */
  came(): void {
    if (this.installer === null) {
      this.end();
    }
  }

  get waiting(): boolean {
    if (this.until === null) {
      return false;
    }
    if (this.installer !== null && !this.deps.alive(this.installer)) {
      this.installer = null;
      this.until = this.deps.dreys() > 0 ? 0 : Math.min(this.until, this.now() + INSTALLER_GONE_MS);
    }
    if (this.now() >= this.until) {
      this.end();
    }
    return this.until !== null;
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  private end(): void {
    if (this.until !== null) {
      [this.until, this.installer] = [null, null];
      this.deps.changed(false);
    }
  }
}
