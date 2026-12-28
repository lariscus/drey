/**
 * Which items of the memory some words mean: the search of a chat, and the older item that a new sentence of the owner
 * puts right. Words are compared as Drey's search compares them, with room for an ending and for a German word inside
 * a longer one. Plain text, no model. Pure.
 */
import { CORRECTS, telling } from './memory-words';
import { alike, wordsIn } from './own-words/word-match';
import { saysAnotherValue } from './same-value';

export { namedByOwner } from './named-by-owner';

interface Matched {
  readonly id: string;
  readonly title: string;
  readonly text: string;
}

/** Dates and numbers are what a correction changes, so they do not say which item is meant. */
const FACT = /^(?:\d.*|jan(?:uar|uary)?|feb(?:ruar|ruary)?|marz|march|apr(?:il)?|mai|may|jun[ie]?|jul[iy]?|aug(?:ust)?|sep(?:t|tember)?|o[ck]t(?:ober)?|nov(?:ember)?|de[cz](?:ember)?|montags?|dienstags?|mittwochs?|donnerstags?|freitags?|samstags?|sonntags?|(?:mon|tues|wednes|thurs|fri|satur|sun)days?|uhr|heute|today|morgen|tomorrow)$/;

const PART_FROM = 4;

/** Whether `asked` stands among `words`: the same, with another ending, with a slip, or as a part of a longer word. */
function stands(words: readonly string[], asked: string): boolean {
  return words.some((word) => alike(word, asked) || (asked.length >= PART_FROM && word.includes(asked)) || (word.length > PART_FROM && asked.includes(word)) || stemOf(word) === stemOf(asked));
}

const stemOf = (word: string): string => (word.length > PART_FROM + 1 ? word.replace(/(?:en|er|es|em|e|n|s)$/, '') : word);

const subjectOf = (text: string): readonly string[] => telling(text).filter((word) => !FACT.test(word) && !CORRECTS.has(word));

const share = (asked: readonly string[], words: readonly string[]): number => (asked.length === 0 ? 0 : asked.filter((word) => stands(words, word)).length / asked.length);

/** The items that hold any of the words, the best first; an id gives its item alone. Nothing asked: all, as they come. */
export function searchItems<T extends Matched>(items: readonly T[], query: string): readonly T[] {
  const ids = new Set(query.split(/[\s,`"[\]]+/));
  const named = items.filter(({ id }) => ids.has(id));
  if (named.length > 0) {
    return named;
  }
  const asked = telling(query);
  if (asked.length === 0) {
    return items;
  }
  return items
    .map((item) => ({ item, all: share(asked, wordsIn(`${item.title} ${item.text}`)), title: share(asked, wordsIn(item.title)) }))
    .filter(({ all }) => all > 0)
    .sort((a, b) => b.all - a.all || b.title - a.title)
    .map(({ item }) => item);
}

/** With a word like *now* or *instead*, or when the model says that something is replaced. */
const ENOUGH = 0.6;
/** Without one the two have to speak of the very same thing. */
const SAME = 0.8;
const NEAR = 0.5;

export interface Older<T> {
  /** The one item the sentence seems to put right. */
  readonly replaced: T | null;
  /** It clearly says the same with another value, so it may take that item's place without a click. */
  readonly clear: boolean;
  /** Items about the same, when no single one is surely meant. */
  readonly near: readonly T[];
}

/**
 * The item `sentence` puts right. `named`: what the model says is replaced, an id or some words of it; '' = nothing.
 * One item has to stand out; between two that fit alike nobody guesses.
 */
export function olderOf<T extends Matched>(items: readonly T[], sentence: string, named: string): Older<T> {
  const byId = items.find(({ id }) => named !== '' && named.split(/[\s,`"[\]]+/).includes(id));
  if (byId !== undefined) {
    return { replaced: byId, clear: saysAnotherValue(sentence, byId.text), near: [] };
  }
  const corrects = named !== '' || wordsIn(sentence).some((word) => CORRECTS.has(word));
  const subject = subjectOf(sentence);
  const said = wordsIn(`${sentence} ${named}`);
  const rated = items
    .map((item) => {
      const [title, text] = [subjectOf(item.title), subjectOf(item.text)];
      const held = Math.max(share(title, said), share(text, said));
      return { item, held, back: share(subject, wordsIn(`${item.title} ${item.text}`)), hint: named === '' ? 0 : share(subjectOf(named), wordsIn(`${item.title} ${item.text}`)) };
    })
    .filter(({ held, hint }) => held >= NEAR || hint >= SAME)
    .sort((a, b) => b.held + b.hint - (a.held + a.hint));
  const [first, second] = rated;
  const fits = first !== undefined && (corrects ? first.held >= ENOUGH || first.hint >= SAME : first.held >= SAME && first.back >= SAME);
  const alone = second === undefined || (first !== undefined && first.held + first.hint > second.held + second.hint);
  return fits && alone ? { replaced: first.item, clear: saysAnotherValue(sentence, first.item.text), near: [] } : { replaced: null, clear: false, near: rated.map(({ item }) => item) };
}
