/**
 * req-844: who the panel head names on a chat bound to a note. A note open as a concept
 * (`kind: concept` in the text as its tab holds it, the same test the turn makes) is the architect's; every other
 * note is Pia's. A note that is not open stays Pia's: the turn reads the note from its tab too. Pure.
 */
import { isConceptNote } from '../../../shared/markdown/note-kind';
import { docKeyOf } from './work.js';

/** What the head needs of an open document. */
export interface HeadDocument {
  readonly vaultId: string | null;
  readonly path: string;
  readonly kind: string;
  readonly buffer: string;
}

export type HeadOnDocumentKey = 'assistant.head.on_document' | 'assistant.head.architect_on_document';

/** The catalog key of the head on a chat bound to `bound` (a doc key). */
export function headOnDocumentKey(bound: string, documents: readonly HeadDocument[]): HeadOnDocumentKey {
  const concept = documents.some((doc) => doc.kind === 'text' && docKeyOf(doc.vaultId, doc.path) === bound && isConceptNote(doc.buffer));
  return concept ? 'assistant.head.architect_on_document' : 'assistant.head.on_document';
}
