import { relativeInside } from '../packages/workspace/src/index';
import { FolderWatch, type FolderWatchDeps, type WatchedVault } from './folder-watch';
import type { VaultEntryHolds } from './vault-entry-in-use';

export type { MinimalFsWatcher, WatchedVault } from './folder-watch';

export interface VaultWatcherDeps extends FolderWatchDeps {
  /** The folders the window shows and that are there: every one of the open workspace. */
  readonly vaults: () => readonly WatchedVault[];
  /** Whether the user turned watching on (Settings → Workspace). */
  readonly isEnabled: () => boolean;
  /** The shown vaults inside `root`: not its content, so not watched with it. */
  readonly vaultsInside: (root: string) => readonly string[];
}

/**
 * The opt-in vault file watcher (ADR-0045, req-14): one {@link FolderWatch}
 * per folder of the open workspace. Each turns *external* changes into one
 * announcer round per burst, under its own vault's id -- per-file index
 * events for `.md` changes plus the `vault:changed` renderer push (tree,
 * panels, clean-tab reloads).
 *
 * Deliberately dumb about *what* changed beyond the path list: the index
 * events and the tree reload are the same machinery a manual refresh
 * uses, just scoped. The app's own writes are suppressed through the
 * `OwnWriteLedger`, so only genuinely external edits announce. A folder
 * inside another one is watched once, as a vault of its own.
 *
 * Lifecycle follows the shown folders and the Settings switch via
 * {@link syncFromConfig} (startup, a change of the vaults or workspaces,
 * `config:change`). A folder that is missing, or whose watch ends with an
 * error, leaves the others alone; the next lifecycle event looks again.
 *
 * A watch that is ready announces one full refresh of its vault: nobody
 * heard of what changed before that.
 *
 * On Windows a folder cannot be renamed while a folder below it is held
 * (D-172), and each watch holds the root of its vault. A folder rename in
 * Drey therefore runs inside {@link releaseWhile}: the watch closes, the
 * rename runs, the watch re-attaches.
 */
export class VaultWatcher implements VaultEntryHolds {
  private readonly watches = new Map<string, FolderWatch>();
  /** Vaults with open {@link releaseWhile} calls, counted; their watch stays closed. */
  private readonly released = new Map<string, number>();
  /** The lifecycle calls run one after another; each reads what is wanted when its turn comes. */
  private lifecycle: Promise<void> = Promise.resolve();
  private releaseEnds: (() => void)[] = [];

  constructor(private readonly deps: VaultWatcherDeps) {}

  /**
   * Starts, stops and restarts the watches to match the setting and the shown
   * folders. What is watched already stays as it is, so every lifecycle event
   * can call this freely.
   */
  syncFromConfig(): Promise<void> {
    return this.inTurn(async () => {
      const wanted = this.wanted();
      await this.close([...this.watches.values()].filter((watch) => !wanted.some((vault) => watch.fits(vault, this.deps.vaultsInside(vault.path)))));
      // Read again after the wait: the workspace may be another one by now.
      for (const vault of this.wanted()) {
        if (!this.watches.has(vault.id) && !this.released.has(vault.id)) {
          this.watches.set(vault.id, new FolderWatch(vault, this.deps.vaultsInside(vault.path), this.deps));
        }
      }
    });
  }

  /**
   * Runs `op` with the handles in `vaultId` released (D-172), and those in
   * the vaults that lie in `folder`, the folder that is about to move. They
   * re-attach afterwards, whether `op` succeeded or threw. A no-op wrapper
   * when none of them is watched. What was
   * pending is delivered first; the new watch refreshes the vault once ready,
   * which covers the time between.
   */
  async releaseWhile<T>(vaultId: string, op: () => Promise<T>, folder?: string): Promise<T> {
    await this.lifecycle;
    const held = [...this.watches.values()].filter(({ vault }) => vault.id === vaultId || (folder !== undefined && relativeInside(folder, vault.path) !== null)).map(({ vault }) => vault.id);
    const ids = new Set([...held, ...(this.released.has(vaultId) ? [vaultId] : [])]);
    if (ids.size === 0) {
      return op();
    }
    ids.forEach((id) => this.released.set(id, (this.released.get(id) ?? 0) + 1));
    try {
      await this.inTurn(() => this.close([...ids].flatMap((id) => this.watches.get(id) ?? []), true));
      return await op();
    } finally {
      ids.forEach((id) => this.releaseOnce(id));
      await this.syncFromConfig();
      this.releaseEnds.splice(0).forEach((ended) => ended());
    }
  }

  /**
   * Resolves once no release is open and every watch has finished its first
   * scan -- what a spec awaits before it removes its temp vault.
   */
  async idle(): Promise<void> {
    await this.lifecycle;
    if (this.released.size > 0) {
      await new Promise<void>((resolve) => this.releaseEnds.push(resolve));
      return this.idle();
    }
    const watches = [...this.watches.values()];
    await Promise.all(watches.map((watch) => watch.settled));
    return watches.some((watch) => this.watches.get(watch.vault.id) !== watch) ? this.idle() : undefined;
  }

  /** Closes every watch and drops any pending (undelivered) batch. */
  stop(): Promise<void> {
    return this.inTurn(() => this.close([...this.watches.values()]));
  }

  isRunning(): boolean {
    return [...this.watches.values()].some((watch) => watch.isRunning());
  }

  private wanted(): readonly WatchedVault[] {
    return this.deps.isEnabled() ? this.deps.vaults() : [];
  }

  private inTurn(step: () => Promise<void>): Promise<void> {
    const done = this.lifecycle.then(step);
    this.lifecycle = done.catch(() => undefined);
    return done;
  }

  /** `again`: they come back, so what is pending is told first. */
  private async close(watches: readonly FolderWatch[], again = false): Promise<void> {
    for (const watch of watches) {
      this.watches.delete(watch.vault.id);
      if (again) {
        watch.flush();
      }
    }
    await Promise.all(watches.map((watch) => watch.stop()));
  }

  private releaseOnce(id: string): void {
    const left = (this.released.get(id) ?? 1) - 1;
    if (left === 0) {
      this.released.delete(id);
    } else {
      this.released.set(id, left);
    }
  }
}
