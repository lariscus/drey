/**
 * One change of a comment file as an operation on one comment. A comment file has several writers (the owner's
 * window, the Assistant, MCP programs, the crew in Drey Service), so nobody writes its whole text from what he read
 * earlier: he says what he changes, and that is applied to the file as it stands (`sidecar-ops.ts`). Plain data: it
 * crosses the IPC.
 */
import { placesOf, type MrsfComment, type MrsfCommentPatch } from './mrsf-types';

export type SidecarOp =
  | { readonly kind: 'add'; readonly comment: MrsfComment }
  | {
      readonly kind: 'update';
      readonly id: string;
      readonly patch: MrsfCommentPatch;
      /** The patched fields as the writer saw them; `null`: absent. */
      readonly was: MrsfCommentPatch;
      /** A decision on a change (accepted, rejected): what was read when it was made. */
      readonly seen?: string;
    }
  | {
      readonly kind: 'remove';
      readonly id: string;
      /** What was read when it was removed ({@link readingOf}). */
      readonly seen: string;
    };

/** What a change puts where, as one comparable text: its places' words and proposals, without their positions. */
export const proposalOf = (comment: MrsfComment): string =>
  JSON.stringify(placesOf(comment).map((place) => [place.selected_text ?? '', place.proposed, place.insertAfter]));

/** What a comment says, as one comparable text: its words, and what it proposes or recorded. Where it points is no part of it. */
export const readingOf = (comment: MrsfComment): string => JSON.stringify([comment.text, proposalOf(comment), comment.x_drey_written ?? '']);

/**
 * What a decision with `outcome` rests on; undefined: on nothing but the comment being there. An acceptance puts the
 * proposed words into the note, so only those count; a rejection turns down what was read.
 */
export function seenOf(outcome: MrsfCommentPatch['x_drey_outcome'], comment: MrsfComment): string | undefined {
  return outcome === 'accepted' ? proposalOf(comment) : outcome === 'rejected' ? readingOf(comment) : undefined;
}

/** The update `patch` of a comment that reads `now`. */
export function updateOp(now: Partial<MrsfComment> & Pick<MrsfComment, 'id'>, patch: MrsfCommentPatch): SidecarOp {
  const keys = Object.keys(patch) as (keyof MrsfCommentPatch)[];
  const was = Object.fromEntries(keys.map((key) => [key, now[key] ?? null])) as MrsfCommentPatch;
  const seen = seenOf(patch.x_drey_outcome, now as MrsfComment);
  return { kind: 'update', id: now.id, patch, was, ...(seen === undefined ? {} : { seen }) };
}

/** An operation that was not applied: its comment is not in the file any more, or it reads differently by now. */
export interface MissedOp {
  readonly op: SidecarOp;
  readonly reason: 'gone' | 'changed';
}

/**
 * The missed operations somebody decided (accepted, rejected, resolved, reopened): he must hear of them. One that only
 * keeps a comment's record in step (where it points, that it was sent) gives way without a word.
 */
export const missedDecisions = (missed: readonly MissedOp[]): readonly MissedOp[] => missed.filter(({ op }) => op.kind !== 'update' || 'resolved' in op.patch);
