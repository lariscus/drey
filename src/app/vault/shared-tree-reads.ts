import type { VaultFileEntry } from '../../../shared/ipc-api';

/**
 * One tree walk per vault per `vault:changed` push (D-161). Every listener
 * of a push — the Files panel, the plugins' `api.vault.listFiles()` —
 * asks for the tree at once; a read that is still running and started
 * after the latest push answers them all. A read from before the push
 * is never joined (it may predate the change), nor is one by a caller
 * that just mutated the vault itself (`fresh`). Nothing is kept once a
 * read settles: this shares a walk in flight, it caches no tree.
 */
export class SharedTreeReads {
  private readonly running = new Map<string, { readonly promise: Promise<VaultFileEntry[]>; readonly push: number }>();
  private push = 0;
  private lastSeq: number | undefined;

  constructor(private readonly list: (vaultId: string) => Promise<VaultFileEntry[]>) {}

  /**
   * A `vault:changed` push landed: reads started before it are stale.
   * Every listener of the push may say so -- the plugins' listeners are
   * registered before the Files panel's and run first (D-161 review) --
   * and a push that carries main's number (`seq`) is counted once.
   */
  pushed(seq?: number): void {
    if (seq !== undefined) {
      if (seq === this.lastSeq) {
        return;
      }
      this.lastSeq = seq;
    }
    this.push += 1;
  }

  read(vaultId: string, opts?: { readonly fresh?: boolean }): Promise<VaultFileEntry[]> {
    const current = this.running.get(vaultId);
    if (opts?.fresh !== true && current !== undefined && current.push === this.push) {
      return current.promise;
    }
    const entry = { promise: this.list(vaultId), push: this.push };
    this.running.set(vaultId, entry);
    const settle = (): void => {
      if (this.running.get(vaultId) === entry) {
        this.running.delete(vaultId);
      }
    };
    entry.promise.then(settle, settle);
    return entry.promise;
  }
}
