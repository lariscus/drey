/**
 * Milestone 937 (H-a): the file a quoted selection came from, recorded on the owner's turn of the
 * Assistant's chat note (`meta.selection`, no frontmatter, ADR-0060). M-a (review round 3): every new owner's turn is
 * stamped — the record, or `'none'` when it quotes no selection — so a quote the owner typed himself is his text.
 */
import type { AskRequest } from '../shared/ask.js';
import type { ChatSelectionMeta } from '../shared/chat-note.js';

/** The record of an ask's selection: its file (its own, else the note's, else the doc key's); `{}` when none is known; `'none'` without one. */
export function selectionRecordOf(request: Pick<AskRequest, 'selection' | 'selectionIn' | 'note'> & { readonly noteKey?: string | null }): ChatSelectionMeta | 'none' {
  if (request.selection === undefined) {
    return 'none';
  }
  const key = request.noteKey?.split('::') ?? [];
  const file = request.selectionIn ?? request.note ?? (key.length === 2 ? { vaultId: key[0]!, path: key[1]! } : null);
  return file === null || file.path === '' ? {} : { path: file.path, ...(file.vaultId === undefined ? {} : { vault: file.vaultId }) };
}
