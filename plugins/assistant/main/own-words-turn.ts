/**
 * What the owner typed himself in a chat (ADR-0208). The composer saw what he pasted or dropped in, and his turn keeps
 * that. Of a message nobody saw being written, only the first paragraph is taken as his.
 */
import type { ChatNoteTurn } from '../../../shared/conversation';
import type { AskRequest } from '../shared/ask';

const withoutQuotes = (text: string): string =>
  text
    .split('\n')
    .filter((line) => !line.startsWith('>'))
    .join('\n')
    .trim();

/** What his turn keeps of it. An errand and *Continue* are a press, and answers repeat the model's words: nothing typed. */
export function typedOf(turns: readonly ChatNoteTurn[], { question, typed, again, goOn, errand, answers }: Pick<AskRequest, 'question' | 'typed' | 'again' | 'goOn' | 'errand' | 'answers'>): true | string | undefined {
  if (goOn === true || errand !== undefined || (answers ?? []).length > 0) {
    return '';
  }
  return typed ?? (again === true ? turns.filter((turn) => turn.role === 'user' && turn.text === question).at(-1)?.meta.typed : undefined);
}

/** A text for each of his messages, oldest first. */
export function ownWords(turns: readonly ChatNoteTurn[]): readonly string[] {
  return turns.flatMap(({ role, meta, text }) => {
    if (role !== 'user' || meta.answers !== undefined) {
      return [];
    }
    return [typeof meta.typed === 'string' ? meta.typed : meta.typed === true ? withoutQuotes(text) : withoutQuotes(text).split(/\n[^\S\n]*\n/)[0]!];
  });
}
