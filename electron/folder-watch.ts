import * as nodePath from 'node:path';
import type { OwnWriteLedger } from './own-write-ledger';
import type { ExternalVaultChanges, VaultChangeAnnouncer } from './vault-change-announcer';

/**
 * The slice of chokidar's `FSWatcher` the watcher actually uses. Keeping
 * the type structural (and the real `chokidar.watch` an injected factory)
 * means this file imports chokidar types only, so the ng/vitest runner can
 * load and test the class without the native watcher stack.
 */
export interface MinimalFsWatcher {
  on(event: string, listener: (...args: unknown[]) => void): unknown;
  close(): Promise<void>;
}

export type VaultWatchEventKind = 'add' | 'change' | 'unlink' | 'addDir' | 'unlinkDir';

/** One folder to watch: a vault of the open workspace. */
export interface WatchedVault {
  readonly id: string;
  readonly path: string;
}

export interface FolderWatchDeps {
  readonly ledger: OwnWriteLedger;
  readonly announcer: Pick<VaultChangeAnnouncer, 'announceExternal' | 'announceFullRefresh'>;
  /** Creates the real watcher (`watchVaultFolder`). */
  readonly watchFactory: (root: string, others: readonly string[]) => MinimalFsWatcher;
  readonly log: (message: string, level?: 'info' | 'warn' | 'error') => void;
  /** Trailing debounce; a burst (OneDrive sync) collapses into one round. */
  readonly debounceMs?: number;
}

const DEFAULT_DEBOUNCE_MS = 300;
const MD_PATH = /\.md$/i;

/**
 * The watcher of one vault's folder (ADR-0045): gathers what other programs
 * changed there and announces it as one round per burst, under this vault's
 * id. Lives until {@link stop}, or until its folder is gone or the watcher
 * reports an error; it never starts again itself.
 */
export class FolderWatch {
  private readonly watcher: MinimalFsWatcher;
  private stopped = false;
  /** chokidar's initial scan also fires per-file events -- gate on `ready`. */
  private ready = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly pendingChanged = new Set<string>();
  private readonly pendingDeleted = new Set<string>();
  /** Files that are no notes, comment files among them: named to the window beside the notes, no index events. */
  private readonly pendingOther = new Set<string>();
  /** Folder events: tree reload only. */
  private structuralDirty = false;
  private settle: () => void = () => undefined;
  /** Resolves once the first scan is done, or the watch has ended. */
  readonly settled = new Promise<void>((resolve) => (this.settle = resolve));

  /** `leftOut`: the vaults inside this one, watched on their own. */
  constructor(
    readonly vault: WatchedVault,
    readonly leftOut: readonly string[],
    private readonly deps: FolderWatchDeps,
  ) {
    this.watcher = deps.watchFactory(vault.path, leftOut);
    this.watcher.on('ready', () => {
      if (this.stopped) {
        return;
      }
      this.ready = true;
      // What changed before, and during the first scan, nobody heard of.
      deps.announcer.announceFullRefresh(vault.id);
      this.settle();
    });
    this.watcher.on('missed', () => {
      if (!this.stopped && this.ready) {
        deps.announcer.announceFullRefresh(vault.id);
      }
    });
    for (const kind of ['add', 'change', 'unlink', 'addDir', 'unlinkDir'] as const) {
      this.watcher.on(kind, (pathArg: unknown, statsArg: unknown) => this.onEvent(kind, pathArg, statsArg));
    }
    this.watcher.on('error', (error: unknown) => {
      // A vanished vault root surfaces here on Windows/OneDrive.
      this.end(error instanceof Error ? error.message : String(error));
    });
    deps.log(`Watching for external changes: ${vault.path}`);
  }

  /**
   * Nothing more is heard of this folder; the next change of the vaults or of the setting starts a new watch. The
   * folder itself may be gone, so everything that lists the vaults looks again, not only what shows this one.
   */
  private end(reason: string): void {
    if (this.stopped) {
      return;
    }
    const wasReady = this.ready;
    this.deps.log(`Vault watcher stopped for ${this.vault.path}: ${reason}`, 'warn');
    void this.stop();
    if (wasReady) {
      this.deps.announcer.announceFullRefresh();
    }
  }

  isRunning(): boolean {
    return !this.stopped;
  }

  /** Whether this watch is what `vault` needs, with these vaults inside it. */
  fits(vault: WatchedVault, inside: readonly string[]): boolean {
    return !this.stopped && vault.id === this.vault.id && vault.path === this.vault.path && [...inside].sort().join('\n') === [...this.leftOut].sort().join('\n');
  }

  /** Closes the watcher and drops any pending (undelivered) batch. */
  async stop(): Promise<void> {
    this.disarm();
    this.stopped = true;
    try {
      await this.watcher.close();
    } catch {
      // Closing a half-dead watcher must not reject the lifecycle path.
    }
    this.settle();
  }

  /** Announces what is pending now, before the debounce ends. */
  flush(): void {
    this.disarm();
    const changedPaths = [...this.pendingChanged].sort();
    const deletedPaths = [...this.pendingDeleted].sort();
    const otherPaths = [...this.pendingOther].sort();
    if (changedPaths.length + deletedPaths.length + otherPaths.length === 0 && !this.structuralDirty) {
      return;
    }
    this.pendingChanged.clear();
    this.pendingDeleted.clear();
    this.pendingOther.clear();
    this.structuralDirty = false;
    this.deps.ledger.prune();
    this.deps.log(`Vault changed externally: ${changedPaths.length} changed, ${deletedPaths.length} deleted, ${otherPaths.length} other`);
    const changes: ExternalVaultChanges = { vaultId: this.vault.id, changedPaths, deletedPaths, ...(otherPaths.length === 0 ? {} : { otherPaths }) };
    this.deps.announcer.announceExternal(changes);
  }

  private onEvent(kind: VaultWatchEventKind, pathArg: unknown, statsArg: unknown): void {
    // Events after the stop (close is async), or from the initial scan
    // before `ready` -- not external changes.
    if (this.stopped || !this.ready || typeof pathArg !== 'string') {
      return;
    }
    const relative = nodePath.relative(this.vault.path, pathArg).split(nodePath.sep).join('/');
    if (relative === '' && kind === 'unlinkDir') {
      this.end('The folder is gone.');
      return;
    }
    // The root itself, or outside the root: both ignored.
    if (relative === '' || relative.startsWith('..')) {
      return;
    }
    const mtime = (statsArg as { mtimeMs?: unknown } | null | undefined)?.mtimeMs;
    if (this.deps.ledger.isOwnEvent(this.vault.id, relative, kind, typeof mtime === 'number' ? mtime : undefined)) {
      return;
    }
    this.gather(kind, relative);
    this.disarm();
    this.timer = setTimeout(() => this.flush(), this.deps.debounceMs ?? DEFAULT_DEBOUNCE_MS);
  }

  private gather(kind: VaultWatchEventKind, relative: string): void {
    if (kind === 'addDir' || kind === 'unlinkDir') {
      // A folder's `.md` children were already delivered as their own
      // `unlink` events first, so the file lists stay exact; the folder
      // itself only dirties the tree.
      this.structuralDirty = true;
    } else if (!MD_PATH.test(relative)) {
      this.pendingOther.add(relative);
    } else if (kind === 'unlink') {
      this.pendingChanged.delete(relative);
      this.pendingDeleted.add(relative);
    } else {
      this.pendingDeleted.delete(relative);
      this.pendingChanged.add(relative);
    }
  }

  private disarm(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
