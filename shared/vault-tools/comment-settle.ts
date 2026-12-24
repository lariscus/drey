/**
 * Who may settle or reopen a thread with `vault_comment_resolve` (ADR-0124, D-283, D-286). A comment may be resolved
 * by any caller. An open change waits for the owner: he accepts or rejects it, and only its own author may take it
 * back. A settled change is opened again only by its author, and never one the owner decided.
 */
import { isDiagramChange, isSuggestion, reopenBlock, sameAuthor, type MrsfComment, type MrsfSidecar } from '../review';
import type { CurrentText } from './current-text';

/** The caller's name, the note's path and its text now (`null`: not read, or gone). */
export interface SettleCall {
  readonly author: string;
  readonly path: string;
  readonly note: CurrentText | null;
}

/** Whether a thread's root proposes or records a change, Drey's or another tool's. */
const isChange = (root: MrsfComment): boolean => root.type === 'suggestion' || isDiagramChange(root);

/** Why the caller may not resolve the open change `root`, or `null`. One Drey did not write is nobody's here. */
export function resolveRefusal(call: SettleCall, root: MrsfComment): string | null {
  if (root.resolved || !isChange(root) || (sameAuthor(root.author, call.author) && (isSuggestion(root) || isDiagramChange(root)))) {
    return null;
  }
  return (
    `Error: thread ${root.id} on ${call.path} is an open change by ${root.author || 'someone else'}: only the owner accepts or rejects it. ` +
    'It stays open. Say what you think in its thread with vault_comment_reply, or ask the owner.'
  );
}

/**
 * D-283: why the model may not open the change `root` again, or `null`. It reopens only its own changes, never one
 * the owner accepted (its text is in the note) or rejected, and never onto a passage that carries an open change.
 */
export function reopenRefusal(call: SettleCall, sidecar: MrsfSidecar, root: MrsfComment): string | null {
  if (!isChange(root)) {
    return null;
  }
  const head = `Error: change ${root.id} on ${call.path}`;
  if (!sameAuthor(root.author, call.author)) {
    return `${head} is by ${root.author || 'someone else'}: you can open only your own changes again.`;
  }
  if (root.x_drey_outcome === 'accepted' || root.x_drey_outcome === 'rejected') {
    return `${head} was ${root.x_drey_outcome} by the owner: it stays settled. Propose it again only when he asks for it.`;
  }
  const block = call.note === null || !isSuggestion(root) ? null : reopenBlock(sidecar, root.id, call.note.text, call.note.changes);
  if (block === null) {
    return null;
  }
  return block.reason === 'own'
    ? `${head} was replaced by change ${block.by.id}, which is still open: it cannot be opened again while that one is.`
    : `${head} cannot be opened again: its passage carries an open change by ${block.by.author} (${block.by.id}). Ask the owner first.`;
}
