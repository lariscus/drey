/** Where the model stops reading a long chat, for the quiet line above the first message it still has. */
import type { ChatNoteView } from '../../../../shared/conversation';
import type { ManifestView } from '../../../../shared/llm';

/**
 * The index of the first turn that went along with the newest answer; null while nothing was left out. Counted back
 * from the question of that answer by what its manifest says went along; a question that got no answer is not sent.
 */
export function firstReadTurn({ turns, manifests }: Pick<ChatNoteView, 'turns' | 'manifests'>): number | null {
  const manifestAt = (at: number): ManifestView | undefined => (turns[at]?.role === 'user' ? undefined : manifests?.[turns[at]?.at ?? '']);
  const last = turns.map((_, at) => at).filter((at) => manifestAt(at) !== undefined).pop();
  const manifest = last === undefined ? undefined : manifestAt(last);
  if (manifest === undefined || !(manifest.droppedTurns > 0)) {
    return null;
  }
  let end = last!;
  while (end > 0 && turns[end]?.role !== 'user') {
    end -= 1;
  }
  while (manifest.conversationTurns > 0 && end > 0 && turns[end - 1]?.role === 'user') {
    end -= 1;
  }
  const first = end - manifest.conversationTurns;
  return first > 0 ? first : null;
}
