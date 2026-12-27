/** What `AttachmentGate` asks of Drey, and who reads what it admits. */
import type { VaultAccess } from '../../shared/vault-tools';
import type { OutsideVerdict } from '../access/outside-path';

/** What the gate reads: the active vault, the workspace's rights, where a path really lies, and a file. */
export interface AttachmentGatePorts {
  activeVaultId(): string | null;
  /** Whether `vaultId` is one of the registry's vaults (a turn's note names its own). */
  knowsVault(vaultId: string): boolean;
  /**
   * The read point's reader of a turn a responder in main answers: whether its connection may read *Private*, `model`
   * the one the turn picked (absent: the connection's own). A target's turn is a reader without the flag.
   */
  readsPrivate(model?: string | null): boolean;
  /** The workspace's rights as that reader reads them; undefined outside a workspace. */
  access(mayReadPrivate: boolean): VaultAccess | undefined;
  /** Where `path` lies once every link is followed, relative to the vault's root; null outside it; rejects when missing. */
  realPath(vaultId: string, path: string): Promise<string | null>;
  /** The file's text; rejects with a `LinkedFileRefusal` for a file with a second name on disk (D-337). */
  readFile(vaultId: string, path: string): Promise<string>;
  /**
   * The line a PDF rides as instead of its text (`shared/pdf-text`); rejects like {@link readFile}, or when `signal` ended
   * it. Absent: a PDF is a binary file. Asked only for a responder in main: a target's `vault_read` opens no PDF.
   */
  pdfLine?(vaultId: string, path: string, signal?: AbortSignal): Promise<string>;
  /** Whether that file has a second name on disk: its open text is judged by this, as a read of it is by `readFile`. */
  otherNames(vaultId: string, path: string): Promise<boolean>;
  /** A file outside every vault, by the lists of all workspaces that hold it, for a reader who may (not) read *Private*. */
  outside(absolutePath: string, mayReadPrivate: boolean): Promise<OutsideVerdict>;
  /**
   * SDK 1.179 (req-999): a file outside every vault a plugin's route shows read-only -- a
   * ticket's changed file of a worker's worktree. It never rides as the note or a selection: untrusted content, and
   * a secret under an ordinary name would reach the model because its tab had the focus.
   */
  readOnlyExternal?(absolutePath: string): boolean;
  /** The vault's chats folder (req-599); absent: `chats`. A conversation's record is judged by it (M2). */
  chatsDirOf?(vaultId: string): string | undefined;
}

/** Who reads what is admitted: a responder in main (Settings' model) or a target (a connection of its own). */
export interface AdmitOptions {
  readonly target?: boolean;
  /** SDK 1.189 (ADR-0141): a target whose connection may read *Private* (`registerTargetReader`); absent = no flag. */
  readonly targetReadsPrivate?: boolean;
  /** Called once when what is admitted came from a *Private* folder (the note, a selection): the turn is bound. */
  readonly onPrivate?: () => void;
  /** M3 (review round 4): the window marked the selection's tab as never saved. */
  readonly unsaved?: boolean;
  /** Only the file's name rides (`TurnSelectionFile.named`). */
  readonly named?: boolean;
  /** Review round 4's sweep: the model picked for the turn (`TurnRequest.model`); absent or null = Settings' model. */
  readonly model?: string | null;
  /** The user pressed Stop while the turn was still being put together. */
  readonly signal?: AbortSignal;
}
