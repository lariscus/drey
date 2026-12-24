/**
 * IPC contract, comments part (ADR-0113): a note's MRSF review sidecar as
 * text, and changes of it as operations on single comments: main applies them
 * to the file as it stands (`shared/ipc-api.ts` is the barrel).
 */
import type { AppliedOps, CommentsLeftKind, SidecarOp } from '../review';

/** A sidecar changed outside the renderer (a vault tool, the watcher): open comments reload. */
export interface ReviewChangedEvent {
  readonly vaultId: string;
  readonly notePath: string;
}

/** Comments are not where their file is (or not gone with it): they lie in `commentFile` of this vault, whole. */
export interface CommentsLeftEvent {
  readonly kind: CommentsLeftKind;
  readonly vaultId: string;
  /** The file they belong to: the moved or copied one's new path, the new file, the deleted one. */
  readonly path: string;
  readonly commentFile: string;
}

export interface ReviewIpc {
  /** The sidecar of `notePath` as text, or `null` when the note has no comments. */
  readReviewSidecar(vaultId: string, notePath: string): Promise<string | null>;
  /**
   * Applies `ops` to the sidecar of `notePath` as it stands, under the note's save lock: its text afterwards (`null`:
   * no comment is left, so no file) and the operations that no longer fit. Rejects when nothing could be written.
   */
  changeReviewSidecar(vaultId: string, notePath: string, ops: readonly SidecarOp[]): Promise<AppliedOps>;
  /** The name the owner's comments carry (`author`, ADR-0113): the OS account's name. */
  reviewAuthor(): Promise<string>;
  /** Subscribes to sidecar changes made in main; returns the unsubscribe. */
  onReviewChanged(callback: (event: ReviewChangedEvent) => void): () => void;
  /** Subscribes to comments a move, a copy, a new file or a deletion left behind; returns the unsubscribe. */
  onCommentsLeft(callback: (event: CommentsLeftEvent) => void): () => void;
}
