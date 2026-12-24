import type { VaultRenameFailure } from '../shared/ipc-api';

/**
 * Something in the main process that keeps handles inside a vault folder
 * and can let go of them for one operation (D-172). On Windows a folder
 * cannot be renamed or moved while a handle is open in a folder below it;
 * the opt-in vault watcher (one handle on each watched vault's folder) is
 * such a holder. `releaseWhile` runs `op` with the holds of `vaultId`
 * released, and those of the vaults inside `folder` (absolute, the one that
 * moves), and restores them afterwards, on success and on failure.
 */
export interface VaultEntryHolds {
  releaseWhile<T>(vaultId: string, op: () => Promise<T>, folder?: string): Promise<T>;
}

/**
 * A rename or move refused by the operating system because the entry is in
 * use (EPERM / EBUSY / EACCES after the retry): a program has the folder
 * or the file open. Nothing was changed. The IPC handlers turn it into a
 * typed {@link VaultRenameFailure}, so the renderer never reads a raw
 * error text.
 */
export class VaultEntryInUseError extends Error {
  constructor(
    readonly entry: 'file' | 'folder',
    readonly osError: unknown,
  ) {
    super(`The ${entry} is in use by another program and was not renamed.`);
    this.name = 'VaultEntryInUseError';
  }

  toFailure(): VaultRenameFailure {
    return { ok: false, reason: 'in-use', entry: this.entry };
  }
}
