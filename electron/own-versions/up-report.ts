/**
 * Tells once that this Drey is up: its window is ready, every plugin of the version runs, and Drey Service answered or is
 * not needed. The helper of an installation waits for it (`OwnVersions.up`). The timers that show a window which is not
 * ready do not count.
 */
export class UpReport {
  private readonly failed = new Set<string>();
  private readonly waits = new Set(['window', 'plugins', 'service']);

  constructor(
    /** The ids of the plugins that belong to the version. */
    private readonly plugins: () => Promise<readonly string[]>,
    private readonly tell: () => Promise<void>,
  ) {}

  pluginActivated(id: string, ok: boolean): void {
    if (!ok) {
      this.failed.add(id);
    }
  }

  /** One of the three is there. */
  async ready(part: 'window' | 'plugins' | 'service'): Promise<void> {
    if (!this.waits.delete(part) || this.waits.size > 0) {
      return;
    }
    if (!(await this.plugins()).some((id) => this.failed.has(id))) {
      await this.tell();
    }
  }
}
