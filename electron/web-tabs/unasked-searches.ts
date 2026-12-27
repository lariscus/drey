/**
 * How much may go out without a question where the owner allowed that for searches (ADR-0189): only words he wrote
 * himself, in plain writing, and only a few times for each message of his. Whoever has more to tell a site is asked about.
 */
import type { UnaskedSearches, WebTabChat } from '../../shared/plugin-api/web-tabs';

const SEARCHES_MOST = 3;
/** Two dates: digits he did not write can say something of what the model read. */
const DIGITS_MOST = 16;

const WORD = String.raw`[\p{L}\p{M}\p{N}]+`;
/** Words with one space between two of them: any other sign can stand for something else. */
const PLAIN = new RegExp(`^${WORD}(?: ${WORD})*$`, 'u');
const wordsOf = (text: string): readonly string[] => text.normalize('NFC').match(new RegExp(WORD, 'gu')) ?? [];

function standIn(message: readonly string[], words: readonly string[]): boolean {
  let at = 0;
  for (const word of message) {
    at += word === words[at] ? 1 : 0;
  }
  return at === words.length;
}

/** Whether the owner wrote these words himself, in this order in one message; as he wrote them, or all in small letters. */
export function wroteHimself(typed: readonly string[]): (text: string) => boolean {
  const messages = typed.map(wordsOf);
  const all = [...messages, ...messages.map((words) => words.map((word) => word.toLowerCase()))];
  return (text) => text === text.normalize('NFC') && PLAIN.test(text) && all.some((message) => standIn(message, wordsOf(text)));
}

const numbersOf = (text: string): readonly string[] => text.match(/\d+/g) ?? [];

/** The digits of these values that stand as no number in his messages. A date he wrote in words has them too. */
function digitsOver(values: readonly string[], typed: readonly string[]): number {
  const his = new Set(typed.flatMap(numbersOf));
  return values.flatMap(numbersOf).reduce((sum, number) => sum + (his.has(number) ? 0 : number.length), 0);
}

export class UnaskedCount {
  private readonly chats = new Map<string, { message: string; used: number; digits: number }>();

  /** What one call of this conversation may do unasked. */
  for({ chat, typed }: Pick<WebTabChat, 'chat' | 'typed'>): UnaskedSearches {
    const his = typed();
    const message = `${his.length} ${his.at(-1) ?? ''}`;
    return {
      own: wroteHimself(his),
      take: (values) => {
        const last = this.chats.get(chat);
        const { used, digits } = last?.message === message ? last : { used: 0, digits: 0 };
        const sent = digits + digitsOver(values, his);
        const goes = used < SEARCHES_MOST && sent <= DIGITS_MOST;
        this.chats.set(chat, { message, used: used + 1, digits: goes ? sent : digits });
        return goes;
      },
    };
  }
}
