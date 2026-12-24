import chokidar from 'chokidar';
import type { MinimalFsWatcher } from './vault-watcher';
import { RecursiveFsWatcher } from './recursive-fs-watcher';
import { watchedContentOf } from './vault-listing';
import { VaultScanRules } from './vault-scan-rules';

/**
 * The real watcher behind `VaultWatcher` (ADR-0045), with the vault-scan
 * rules; `others` are the shown vaults inside it, which are not its content.
 * What lies in a folder git ignores is left out too; the ignore files are
 * read once, before the watch begins. On Windows one handle on the root
 * tells of everything in it. Elsewhere chokidar takes one per folder, which
 * blocks no rename there. One function, so the process spec of D-172 attaches it
 * exactly as the app does.
 */
export function watchVaultFolder(root: string, others: readonly string[]): MinimalFsWatcher {
  const rules = new VaultScanRules(root, others);
  const content = watchedContentOf({ root, others });
  if (process.platform === 'win32') {
    return new RecursiveFsWatcher(root, rules, content);
  }
  return new WatcherToCome(
    content.then(({ isIgnored }) => () => {
      const leftOut = (p: string): boolean => {
        const rel = rules.relativeOf(p);
        return rel !== null && isIgnored(rel);
      };
      return chokidar.watch(root, {
        // The initial scan must not announce every existing file as a
        // change; the `ready` gate covers anything that slips through.
        ignoreInitial: true,
        // What the file tree and the indexes leave out must never reach them (T-0044).
        ignored: (p: string) => rules.hidesPath(p) || leftOut(p),
        // OneDrive & friends deliver files in flux; wait for the write
        // to settle so indexes never see half a file.
        awaitWriteFinish: { stabilityThreshold: 500, pollInterval: 100 },
      });
    }),
  );
}

/** A watcher that is made once its preparation is done; one closed before that is never made. */
class WatcherToCome implements MinimalFsWatcher {
  private readonly listeners: (readonly [string, (...args: unknown[]) => void])[] = [];
  private readonly made: Promise<MinimalFsWatcher | null>;
  private closed = false;

  constructor(prepared: Promise<() => MinimalFsWatcher>) {
    this.made = prepared.then(
      (make) => {
        const watcher = this.closed ? null : make();
        this.listeners.forEach(([event, listener]) => watcher?.on(event, listener));
        return watcher;
      },
      (error: unknown) => {
        this.listeners.filter(([event]) => event === 'error').forEach(([, listener]) => listener(error));
        return null;
      },
    );
  }

  /** Listeners are taken until the watcher is made, which is never before the caller's own turn ends. */
  on(event: string, listener: (...args: unknown[]) => void): this {
    this.listeners.push([event, listener]);
    return this;
  }

  async close(): Promise<void> {
    this.closed = true;
    await (await this.made)?.close();
  }
}
