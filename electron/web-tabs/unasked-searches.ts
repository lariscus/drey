/**
 * How much may go out without a question where the owner allowed that for searches (ADR-0189): only words he wrote
 * himself, in plain writing, and only a few times for each message of his. Whoever has more to tell a site is asked about.
 */
import type { UnaskedSearches, WebTabChat } from '../../shared/plugin-api/web-tabs';

const SEARCHES_MOST = 3;

const WORD = String.raw`[\p{L}\p{M}\p{N}]+`;
/** Words with at most one plain sign between two of them: a row of signs can stand for something else. */
const PLAIN = new RegExp(`^${WORD}(?:(?: ?[,;:&+/] ?|['’.\\-@_]| )${WORD})*[.?!]?$`, 'u');
const wordsOf = (text: string): readonly string[] => text.normalize('NFC').match(new RegExp(WORD, 'gu')) ?? [];

/** Whether the owner wrote every word of a text himself, in the messages of this conversation, and at least as many in one of them. */
export function wroteHimself(typed: readonly string[]): (text: string) => boolean {
  const messages = typed.map(wordsOf);
  const most = Math.max(0, ...messages.map((words) => words.length));
  const his = new Set(messages.flat().flatMap((word) => [word, word.toLowerCase(), word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()]));
  return (text) => {
    const words = wordsOf(text);
    return text === text.normalize('NFC') && PLAIN.test(text) && words.length <= most && words.every((word) => his.has(word));
  };
}

export class UnaskedCount {
  private readonly chats = new Map<string, { message: string; used: number }>();

  /** What one call of this conversation may do unasked. */
  for({ chat, typed }: Pick<WebTabChat, 'chat' | 'typed'>): UnaskedSearches {
    const his = typed();
    const message = `${his.length} ${his.at(-1) ?? ''}`;
    return {
      own: wroteHimself(his),
      take: () => {
        const last = this.chats.get(chat);
        const used = last?.message === message ? last.used : 0;
        this.chats.set(chat, { message, used: used + 1 });
        return used < SEARCHES_MOST;
      },
    };
  }
}
