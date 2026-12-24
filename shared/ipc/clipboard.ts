/**
 * IPC contract, system clipboard part (req-765) (`shared/ipc-api.ts` is the barrel).
 *
 * The Files panel's *Copy* puts the copied entries on the operating
 * system's clipboard as a file list, so *Paste* in Explorer copies them.
 * The renderer names entries by vault id and vault-relative path; main
 * resolves them through the vault manager — an absolute path never
 * crosses the bridge.
 */

/** One entry of a vault, as the Files panel knows it. */
export interface VaultEntryRef {
  readonly vaultId: string;
  /** Forward-slash path relative to the vault's root. */
  readonly relativePath: string;
}

/** Why main refused an entry: nothing is written then. */
export type SystemClipboardRefusal =
  /** The vault id is not registered. */
  | 'unknown-vault'
  /** The path would leave the vault (`..`, an absolute path, the root itself). */
  | 'outside'
  /** A dot entry or a reserved root folder the Files panel does not show. */
  | 'hidden'
  /** Nothing on disk at that path. */
  | 'missing';

/** The answer of one write; the call never rejects. */
export type SystemClipboardOutcome =
  /** The file list is on the system clipboard, with the copy effect. */
  | { readonly kind: 'written'; readonly count: number }
  /** This platform has no file-list clipboard: the copy stays in the app. */
  | { readonly kind: 'unsupported' }
  /** One entry was refused; the system clipboard was left as it was. */
  | {
      readonly kind: 'refused';
      readonly vaultId: string;
      readonly relativePath: string;
      readonly reason: SystemClipboardRefusal;
    }
  /** The operating system refused the write. */
  | { readonly kind: 'failed'; readonly message: string };

/** Writing the system clipboard through the main process. */
export interface ClipboardIpc {
  /**
   * Puts `entries` on the system clipboard as a file list with the copy
   * effect (on Windows: the shell's file-drop format and
   * `Preferred DropEffect`), replacing what was there. An empty list
   * writes nothing and answers `written` with a count of 0.
   */
  copyEntriesToSystemClipboard(entries: readonly VaultEntryRef[]): Promise<SystemClipboardOutcome>;
}
