import { pathOfKey, vaultIdOfKey } from '../services/open-doc';
import type { CommentOutbox } from './comment-outbox.service';
import type { ReviewDoc } from './review-doc';

/** A note that is open in no tab: its text on disk and its comments, for a change that is proposed for it. */
export interface ClosedNote {
  /** Null: the comments could not be read now. */
  readonly review: ReviewDoc | null;
  readonly text: string;
}

/** Reads the note `key` and its comments; null when there is no such note. */
export function readClosedNote(key: string, outbox: CommentOutbox): Promise<ClosedNote | null> {
  const [vaultId, path] = [vaultIdOfKey(key) ?? '', pathOfKey(key)];
  return outbox.inTurn(key, async () => {
    const note = await window.dreyApi.readVaultFileIfPresent(path, vaultId).catch(() => null);
    if (note === null) {
      return null;
    }
    const text = note.content.replace(/\r\n/g, '\n');
    const comments = await window.dreyApi.readReviewSidecar(vaultId, path).then((read) => ({ read }), () => null);
    if (comments === null) {
      return { review: null, text };
    }
    const { ReviewDoc } = await import('./review-doc');
    await outbox.ready;
    const review = ReviewDoc.read(path, comments.read, text);
    const waiting = outbox.pending(key);
    if (waiting.length > 0) {
      review.adopt(comments.read, text, false, waiting);
    }
    return { review, text };
  });
}
