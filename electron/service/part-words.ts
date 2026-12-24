import { cutText } from '../../shared/cut-text';
import type { DreyServicePart, Log } from './service-types';
import { messageOf } from './service-types';

const MAX_WORDS = 500;

/** The work that ends with the service, told by the parts. */
export interface PartWork {
  readonly count: number;
  /** What the parts say of theirs. */
  readonly words: readonly string[];
  /** How much belongs to parts that say nothing of it. */
  readonly other: number;
}

/** What the owner decides about when Drey quits: the work that runs, and what would start next. */
export interface QuitWork extends PartWork {
  readonly waiting: PartWork;
  /** False when a part could not say: its work may run all the same. */
  readonly sure: boolean;
}

export const NO_WORK: PartWork = { count: 0, words: [], other: 0 };

/** What a part says in its own words; null for one that says nothing, or not a text. */
export function wordsOf({ id, words }: Pick<DreyServicePart, 'id' | 'words'>, say: (words: NonNullable<DreyServicePart['words']>) => string | undefined, log: Log): string | null {
  try {
    const text: unknown = words === undefined ? undefined : say(words);
    return typeof text === 'string' && text !== '' ? cutText(text, MAX_WORDS) : null;
  } catch (error) {
    log(`${id}: its words failed: ${messageOf(error)}`, 'warn');
    return null;
  }
}

/** The pieces of work of every part, with the words for them. */
export function workOf(counts: readonly (readonly [DreyServicePart, number])[], log: Log, kind: 'work' | 'waiting' = 'work'): PartWork {
  const told = counts.filter(([, count]) => count > 0).map(([part, count]) => ({ count, words: wordsOf(part, (words) => words[kind]?.(count), log) }));
  const sum = (some: readonly { readonly count: number }[]): number => some.reduce((total, { count }) => total + count, 0);
  return { count: sum(told), words: told.flatMap(({ words }) => (words === null ? [] : [words])), other: sum(told.filter(({ words }) => words === null)) };
}
