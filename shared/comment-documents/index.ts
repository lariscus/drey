/** `shared/comment-documents`: documents of plugins that take comments like a note (ADR-0163). Import from here. */
export { CommentDocumentRegistry, isDocumentName, type CommentDocuments, type OpenedDocument } from './registry';
export type {
  CommentDocument,
  CommentDocumentInfo,
  CommentDocumentSource,
  CommentKept,
  CommentWriter,
  DocumentMessage,
  DocumentText,
  DocumentThread,
  ProgramComment,
  ProgramMessage,
} from './types';
