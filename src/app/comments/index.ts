/**
 * Comments on notes (ADR-0113, req-402): the service the Comments panel and
 * the editor extension share, the per-note model, and the card helpers.
 */
export { CommentsService, type CommentDraft } from './comments.service';
export { CommentOutbox } from './comment-outbox.service';
export { CommentRevisers } from './comment-revisers.service';
export { ReviewRegistry } from './review-registry.service';
export { SuggestionsService } from './suggestions.service';
export { DiagramChangesService, type DiagramChangeCard, type DiagramTarget } from './diagram-changes.service';
export type { ReviewDoc, PlacedThread, ThreadPlace } from './review-doc';
export { registerCommentsEditor } from './comments-editor';
export { commentAge, linkSegments, type CommentAge, type TextSegment } from './comment-format';
export { mountReviewLane, type LaneEntry, type PlaceRow } from './review-lane';
export { CommentLists } from './documents';
export { ReviewMenu } from './review-menu';
export { ProposalsService } from './proposals';
export { DiagramChange } from './diagram-change';
