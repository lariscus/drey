/** A message from a page outside Drey (ADR-0215) as its chat keeps it: his answers and his words, and whether it stands there. */
import { isUnasked } from '../../../shared/conversation';
import type { OwnerChatMessage } from '../../../shared/plugin-api';
import { answerMessage, type ChatAnswerMeta, type ChatNoteTurn, type ChatQuestionMeta } from '../shared/chat-note.js';
import type { SentPlace } from './sent-book';

/** The turn whose questions wait: hers, and he wrote nothing after it. What Pia said by herself since closes none. */
export function askingIn(turns: readonly ChatNoteTurn[]): ChatNoteTurn | null {
  const last = turns.filter((turn) => !isUnasked(turn)).at(-1);
  return last?.role === 'assistant' && last.meta.questions !== undefined ? last : null;
}

/** What he picked under each of the questions, then his words. */
export function wordsOf({ text, answers = [] }: Pick<OwnerChatMessage, 'text' | 'answers'>, asking: ChatNoteTurn | null): { readonly text: string; readonly answers: ChatAnswerMeta[] } {
  const questions: readonly ChatQuestionMeta[] = asking?.meta.questions ?? [];
  const picked = answers.flatMap(({ question, picked: ticks, own }): ChatAnswerMeta[] => {
    const asked = questions.find(({ q }) => q === question);
    return asked === undefined ? [] : [{ q: question, ticks: ticks.filter((tick) => asked.options[tick] !== undefined), ...(own === undefined || own.trim() === '' ? {} : { own }) }];
  });
  return { text: [answerMessage(questions, picked), text].filter((part) => part.trim() !== '').join('\n\n'), answers: picked };
}

/** The words alone: the note writes marks of its own that stand in them another way. */
const bare = (text: string): string => text.replace(/[^\p{L}\p{N}]/gu, '');

/**
 * What became of the message with the words `text`: it has an answer, it stands there without one, or it is not there.
 * The note may have lost or got turns before it, and two messages can be of one second.
 */
export function foundAt(turns: readonly ChatNoteTurn[], { at, turn: place }: NonNullable<SentPlace>, text: string): 'answered' | 'open' | 'gone' {
  const then = (turn: ChatNoteTurn | undefined): boolean => turn?.role === 'user' && turn.at === at;
  const his = (turn: ChatNoteTurn | undefined): boolean => turn !== undefined && then(turn) && bare(turn.text).endsWith(bare(text));
  const found = his(turns[place]) ? place : turns.findIndex(his);
  if (found === -1) {
    return 'gone';
  }
  return turns.slice(found + 1).find((turn) => !isUnasked(turn))?.role === 'assistant' ? 'answered' : 'open';
}
