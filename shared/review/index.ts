/**
 * Comments on notes as MRSF 1.0 sidecars (ADR-0113): the pure halves both
 * sides share — the sidecar reader/writer, threads, re-anchoring and the
 * file rule.
 */
export { placesSeen, seenPlaces, settlePlaces, type SeenPlace } from './change-parts';
export { reopenBlock, type ReopenBlock } from './change-reopen';
export {
  type ChangeWrite,
  type EditorPlaces,
  type Held,
  furtherOf,
  suggestionsInTheWay,
  type Superseded,
  writeChange,
} from './change-store';
export {
  type CommentDisk,
  CommentFiles,
  type CommentsLeftKind,
  type CommentTrip,
  type FileLock,
} from './comment-files';
export { companionSignature, rememberCompanionNames, sameAuthor } from './companion-author';
export { canRecordChange, canRestore, contentHash, isDiagramChange, recordDiagramChange, type RecordedWrite } from './diagram-change';
export { MrsfSidecar } from './mrsf-sidecar';
export {
  type ChangePlace,
  COMPANION_AUTHOR,
  isSuggestion,
  type MrsfComment,
  type MrsfCommentPatch,
  type MrsfPlace,
  type MrsfReadFailure,
  type MrsfWording,
  placesOf,
  type SuggestionOutcome,
  wordingsOf,
} from './mrsf-types';
export { contextOf, heldFor, type HeldSpan, locatePlaces, type PlaceContext, placeKey } from './place-fit';
export { type AnchorStatus, reanchor } from './reanchor';
export { readSidecarOps } from './sidecar-op-shape';
export { missedDecisions, type MissedOp, proposalOf, type SidecarOp, updateOp } from './sidecar-op';
export {
  type AppliedOps,
  applyOpsTo,
  applySidecarOps,
  openSidecar,
  type SidecarChange,
  sidecarText,
  UnreadableSidecarError,
} from './sidecar-ops';
export {
  canCarryReview,
  commentedPathOf,
  isCommentFile,
  isReviewSidecar,
  mrsfTimestamp,
  newCommentId,
  REVIEW_SIDECAR_SUFFIX,
  reviewSidecarPathFor,
} from './sidecar-path';
export { applySuggestion, type ProposedChange, sectionAt } from './suggestions';
export { lineAt, lineStarts, type MrsfSpan, rangeOf, spanOf } from './text-positions';
export { buildThreads, countThreadsAwaiting, type ReviewThread } from './threads';
export { proposeTrackedChanges } from './tracked-changes';
export { waitingProposals } from './waiting-proposals';
