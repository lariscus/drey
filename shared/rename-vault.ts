import type { VaultFileEntry } from './ipc-api';
import type { CommentsLeftKind } from './review';

/** A comment file that is not where its file is, and why. */
export interface LeftComments {
  readonly file: string;
  readonly kind: CommentsLeftKind;
}

/** What a write checks inside the save lock: a rename and a tool write over exactly the text they read. */
export interface LinkWriteOptions {
  readonly origin?: string;
  readonly baseModifiedMs?: number;
  readonly mustExist?: boolean;
  /** A new file: one that is there by now is never replaced. */
  readonly mustBeNew?: boolean;
}

/** An attachment that would go along with a moved note, or be copied after it into another vault. */
export interface Travel {
  readonly from: string;
  readonly to: string;
  readonly fromVaultId: string;
  readonly toVaultId: string;
}

/** Whether an attachment may go there. One that may not stays, and the links to it are rewritten. */
export type TravelTest = (asset: Travel) => Promise<boolean>;

/** A rename that is not done yet. */
export interface PlannedMove {
  readonly fromRel: string;
  readonly toRel: string;
  readonly fromVaultId: string;
  readonly toVaultId: string;
}

/**
 * What a rename needs of the vault it runs in (req-167 moved the rewriter
 * into `shared/`): Drey's `VaultManager` satisfies it, and so does Drey
 * Service's vault over the files on disk.
 */
export interface RenameVault {
  listFiles(vaultId?: string): Promise<VaultFileEntry[]>;
  readFile(relativePath: string, vaultId?: string): Promise<{ content: string; modifiedMs?: number }>;
  /** With `baseModifiedMs` a note that is newer than that rejects with {@link NoteChangedError}, nothing written. */
  writeFile(relativePath: string, content: string, vaultId?: string, opts?: LinkWriteOptions): Promise<number>;
  renameEntry(fromRel: string, toRel: string, fromVaultId?: string, toVaultId?: string): Promise<string>;
  /** The comments the last changes left where they do not belong, each told once: a host that tells its owner itself has none. */
  takeCommentsLeft?(): LeftComments[];
  removeDirIfEmpty(relativePath: string, vaultId?: string): Promise<void>;
  copyEntry(srcRel: string, destDirRel: string, srcVaultId?: string, destVaultId?: string): Promise<string>;
  /**
   * Whether git would ignore a file (ADR-0116) that `move` brings to a new place, for the folders `folders` of that
   * place. Optional: without it, or with null, a moved file stays what the listing said of it.
   */
  ignoreTest?(folders: readonly string[], move: PlannedMove): Promise<((path: string) => boolean) | null>;
  /**
   * Every note's modification time (D-161). Optional: a vault that offers
   * it (and `modifiedMs` on a read) lets an apply reuse the text its
   * preview read for every note whose time is unchanged; without it every
   * plan reads afresh.
   */
  listMarkdownStats?(vaultId?: string): Promise<ReadonlyArray<{ path: string; mtimeMs: number; size: number }>>;
}

/**
 * Watches a rename as it runs (req-792): `progress` hears each note read
 * (`checking`) and each note or attachment written (`updating`);
 * `cancelled` is asked before every read and once more before the rename
 * itself -- never after, so a rename is either untouched or complete.
 */
export interface RenameWatch {
  progress(phase: 'checking' | 'updating', done: number, total: number): void;
  cancelled(): boolean;
}

/** The owner cancelled a rename before anything was written (req-792). */
export class RenameCancelledError extends Error {
  constructor() {
    super('The rename was cancelled.');
    this.name = 'RenameCancelledError';
  }
}

export const UNWATCHED: RenameWatch = { progress: () => undefined, cancelled: () => false };
