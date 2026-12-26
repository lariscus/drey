/**
 * Where the comments of one document are kept, as the four comment tools use it (ADR-0163): a note's in its review
 * sidecar (`comments.ts`), a registered document's with the plugin it belongs to (`document-comments.ts`).
 */
import { isDocumentName } from '../comment-documents';
import { vaultCommentAdd } from './comment-add';
import { vaultCommentReply, vaultCommentResolve, vaultComments, type CommentCall } from './comments';
import { DocumentComments, listDocuments } from './document-comments';
import type { McpToolResult } from './types';

type Args = Record<string, unknown>;

export interface CommentStore {
  read(args: Args): Promise<McpToolResult>;
  add(args: Args): Promise<McpToolResult>;
  reply(args: Args): Promise<McpToolResult>;
  resolve(args: Args): Promise<McpToolResult>;
}

/** The notes of the vaults: format and rules of ADR-0113. */
const noteComments = (call: CommentCall): CommentStore => ({
  read: (args) => vaultComments(call, args),
  add: (args) => vaultCommentAdd(call, args),
  reply: (args) => vaultCommentReply(call, args),
  resolve: (args) => vaultCommentResolve(call, args),
});

/** The store of the document a call names: a host without registered documents knows notes alone. */
function storeFor(call: CommentCall, args: Args): CommentStore {
  const { documents } = call.deps;
  return documents !== undefined && isDocumentName(args['path']) ? new DocumentComments(call, documents) : noteComments(call);
}

/** Runs the comment tool `name`; null: it is none. */
export async function commentTool(name: string, call: CommentCall, args: Args): Promise<McpToolResult | null> {
  switch (name) {
    case 'vault_comments': {
      const { documents } = call.deps;
      const unnamed = typeof args['path'] !== 'string' || args['path'].trim() === '';
      return documents !== undefined && unnamed ? listDocuments(call, documents) : storeFor(call, args).read(args);
    }
    case 'vault_comment_add':
      return storeFor(call, args).add(args);
    case 'vault_comment_reply':
      return storeFor(call, args).reply(args);
    case 'vault_comment_resolve':
      return storeFor(call, args).resolve(args);
    default:
      return null;
  }
}
