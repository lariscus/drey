/**
 * A note's threads as the cards and the text draw them (ADR-0113, req-830, req-831): where each points, how they
 * sort, and the marks of the open and of the settled ones. Pure; `ReviewDoc` holds the state.
 */
import { isSuggestion, placesOf, wordingsOf, type ReviewThread } from '../../../shared/review';
import type { ReviewMark } from '@markdown-surface/review-marks';
import type { ThreadPlace } from './change-fit';

/** A thread as the cards draw it: the comments plus where it points — a comment's passage, a change's places. */
export interface PlacedThread extends ReviewThread {
  /** The first place: a comment's passage, a change's first place. */
  readonly place: ThreadPlace;
  /** Every place of a change, in order (req-830); a comment has the one. */
  readonly places: readonly ThreadPlace[];
  /** The passage the card quotes: the selected text, else the text now at the anchor. */
  readonly quote: string;
}

/** Whether a thread is drawn in the text itself and has no card: an open proposal, or a question with answers, that nobody talked about. */
export function drawnInText({ root, replies }: Pick<PlacedThread, 'root' | 'replies'>): boolean {
  return !root.resolved && replies.length === 0 && (isSuggestion(root) || wordingsOf(root).length > 0);
}

/** Whether every place of a thread points into the text. */
export const pointed = (places: readonly ThreadPlace[]): boolean => places.length > 0 && places.every((place) => place.from !== undefined && place.to !== undefined);

/** The sort rank of a thread: detached first, then by its first place, a note-level one last. */
export const rankOf = (places: readonly ThreadPlace[]): number => {
  if (places.length === 0 || places.some((place) => place.status === 'detached')) {
    return -1;
  }
  const first = places[0]!;
  return first.status === 'document' ? Number.MAX_SAFE_INTEGER : (first.from ?? 0);
};

/** The highlights of the open threads: one per place of a change, one for a comment (req-830). */
export function openMarks(threads: readonly PlacedThread[]): ReviewMark[] {
  // req-675: every change is a tracked change; the surface draws them so.
  const flag = { tracked: true };
  return threads
    .filter((t) => !t.root.resolved && pointed(t.places))
    .flatMap((t): ReviewMark[] => {
      const first = t.places[0]!;
      const shown = drawnInText(t) ? { inText: true } : {};
      if (!isSuggestion(t.root)) {
        return [{ id: t.root.id, from: first.from!, to: first.to!, kind: 'comment', ...flag, ...shown }];
      }
      return placesOf(t.root).map((place, i): ReviewMark => {
        const at = t.places[i]!;
        return { id: t.root.id, from: at.from!, to: at.to!, kind: 'suggestion', proposed: place.proposed, insert: place.insertAfter, ...flag, ...shown };
      });
    });
}

/**
 * req-831: where the settled threads (accepted, rejected, resolved) stand — one mark at a change's first place
 * or a comment's passage, `settled`: nothing in the text, a card in the lane while *Show resolved* is on.
 */
export function settledMarks(threads: readonly PlacedThread[]): ReviewMark[] {
  return threads
    .filter((t) => t.root.resolved && pointed(t.places))
    .map((t): ReviewMark => {
      const first = t.places[0]!;
      return { id: t.root.id, from: first.from!, to: first.to!, kind: isSuggestion(t.root) ? 'suggestion' : 'comment', settled: true };
    });
}
